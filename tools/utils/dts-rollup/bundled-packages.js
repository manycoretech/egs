import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findPackageJSON } from 'node:module';
import { API } from 'typescript/sync';
import {
    SyntaxKind,
    isExportAssignment,
    isExportDeclaration,
    isIdentifier,
    isImportDeclaration,
    isImportTypeNode,
    isLiteralTypeNode,
    isModuleBlock,
    isModuleDeclaration,
    isNamedExports,
    isStringLiteral,
} from 'typescript/ast';
import {
    applyTextEdits,
    findModifier,
    getImportBindingNames,
    getTopLevelDeclarationNames,
    hasModifier,
    isExternalModuleName,
    isPlainObject,
    withSourceFile,
} from './text-edits.js';

function readJsonFile(filePath) {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function getPackageDependencyNames(packageJson) {
    return [
        ...Object.keys(packageJson.dependencies ?? {}),
        ...Object.keys(packageJson.peerDependencies ?? {}),
        ...Object.keys(packageJson.optionalDependencies ?? {}),
    ];
}

function resolveExportTypesEntry(exportTarget) {
    if (!exportTarget) {
        return null;
    }
    if (typeof exportTarget === 'string') {
        return exportTarget.endsWith('.d.ts') ? exportTarget : null;
    }
    if (isPlainObject(exportTarget)) {
        if (typeof exportTarget.types === 'string') {
            return exportTarget.types;
        }
        return resolveExportTypesEntry(exportTarget.import) ?? resolveExportTypesEntry(exportTarget.default);
    }
    return null;
}

function getPackageDeclarationEntry(packageJson) {
    return (
        packageJson.types ??
        packageJson.typings ??
        resolveExportTypesEntry(packageJson.exports?.['.']) ??
        resolveExportTypesEntry(packageJson.exports)
    );
}

function resolvePackageDeclarationPath(packageRoot, publishRoot, declaration) {
    const releaseDeclarationPath = path.resolve(packageRoot, publishRoot, declaration);
    if (fs.existsSync(releaseDeclarationPath)) {
        return releaseDeclarationPath;
    }

    const sourceDeclarationPath = path.resolve(packageRoot, declaration);
    if (fs.existsSync(sourceDeclarationPath)) {
        return sourceDeclarationPath;
    }

    return null;
}

function resolvePackageInfo(fromDir, packageName, fallbackDir) {
    let packageJsonPath;
    try {
        packageJsonPath = findPackageJSON(packageName, pathToFileURL(path.join(fromDir, 'package.json')));
    } catch {
        packageJsonPath = undefined;
    }

    if (!packageJsonPath && fallbackDir && fallbackDir !== fromDir) {
        try {
            packageJsonPath = findPackageJSON(packageName, pathToFileURL(path.join(fallbackDir, 'package.json')));
        } catch {
            packageJsonPath = undefined;
        }
    }

    if (!packageJsonPath) {
        return null;
    }

    const realPackageJsonPath = fs.realpathSync(packageJsonPath);
    const packageJson = readJsonFile(realPackageJsonPath);
    const packageRoot = path.dirname(realPackageJsonPath);
    const declaration = getPackageDeclarationEntry(packageJson);
    const publishRoot = typeof packageJson.release?.publishRoot === 'string' ? packageJson.release.publishRoot : '.';
    const declarationPath = declaration ? resolvePackageDeclarationPath(packageRoot, publishRoot, declaration) : null;

    return {
        name: packageJson.name ?? packageName,
        packageJson,
        packageRoot,
        declarationPath,
        hasReleaseDeclaration: Boolean(declarationPath && packageJson.release?.publishRoot),
    };
}

export function collectBundledPackageInfos(projectDir, bundledPackages) {
    const bundledPackageInfos = new Map();
    const queuedNames = new Set(bundledPackages);
    const pendingPackages = bundledPackages.map(packageName => ({
        packageName,
        fromDir: projectDir,
        explicit: true,
    }));

    while (pendingPackages.length > 0) {
        const { packageName, fromDir, explicit } = pendingPackages.shift();
        if (bundledPackageInfos.has(packageName)) {
            continue;
        }

        const packageInfo = resolvePackageInfo(fromDir, packageName, projectDir);
        if (!packageInfo) {
            if (explicit) {
                throw new Error(`Unable to resolve bundled package "${packageName}" from "${fromDir}".`);
            }
            continue;
        }

        if (!packageInfo.declarationPath) {
            if (explicit) {
                throw new Error(`Unable to find bundled declaration output for "${packageName}".`);
            }
            continue;
        }

        if (!explicit && !packageInfo.hasReleaseDeclaration) {
            continue;
        }

        bundledPackageInfos.set(packageInfo.name, packageInfo);

        for (const dependencyName of getPackageDependencyNames(packageInfo.packageJson)) {
            if (bundledPackageInfos.has(dependencyName) || queuedNames.has(dependencyName)) {
                continue;
            }
            queuedNames.add(dependencyName);
            pendingPackages.push({
                packageName: dependencyName,
                fromDir: packageInfo.packageRoot,
                explicit: false,
            });
        }
    }

    return [...bundledPackageInfos.values()];
}

function isReexportOnlyNamespace(statement) {
    if (!isModuleDeclaration(statement) || !isIdentifier(statement.name)) {
        return false;
    }
    if (!statement.body || !isModuleBlock(statement.body) || statement.body.statements.length === 0) {
        return false;
    }
    return statement.body.statements.every(
        inner =>
            isExportDeclaration(inner) &&
            !inner.moduleSpecifier &&
            inner.exportClause &&
            isNamedExports(inner.exportClause),
    );
}

function hasRelativeModuleSpecifiers(sourceFile) {
    let found = false;

    function visit(node) {
        if (found) {
            return;
        }
        if (
            (isImportDeclaration(node) || isExportDeclaration(node)) &&
            node.moduleSpecifier &&
            isStringLiteral(node.moduleSpecifier) &&
            !isExternalModuleName(node.moduleSpecifier.text)
        ) {
            found = true;
            return;
        }
        if (
            isImportTypeNode(node) &&
            isLiteralTypeNode(node.argument) &&
            isStringLiteral(node.argument.literal) &&
            !isExternalModuleName(node.argument.literal.text)
        ) {
            found = true;
            return;
        }
        node.forEachChild(visit);
    }

    visit(sourceFile);
    return found;
}

function collectReferencedIdentifiers(statements) {
    const referenced = new Set();

    function visit(node) {
        if (isIdentifier(node)) {
            referenced.add(node.text);
        }
        node.forEachChild(visit);
    }

    for (const statement of statements) {
        visit(statement);
    }

    return referenced;
}

function extractLeadingTripleSlashDirectives(sourceText) {
    const directives = [];
    for (const line of sourceText.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.startsWith('///')) {
            directives.push(trimmed);
        } else if (trimmed.length > 0 && !trimmed.startsWith('//')) {
            break;
        }
    }
    return directives;
}

function stripExportModifiers(statement, sourceFile) {
    const exportModifier = findModifier(statement, SyntaxKind.ExportKeyword);
    const defaultModifier = findModifier(statement, SyntaxKind.DefaultKeyword);
    const fullStart = statement.getFullStart();
    const raw = statement.getFullText(sourceFile);
    const edits = [];

    for (const modifier of [exportModifier, defaultModifier]) {
        if (!modifier) {
            continue;
        }
        const relStart = modifier.getStart(sourceFile) - fullStart;
        let relEnd = modifier.getEnd() - fullStart;
        while (relEnd < raw.length && (raw[relEnd] === ' ' || raw[relEnd] === '\t')) {
            relEnd += 1;
        }
        edits.push({ start: relStart, end: relEnd, text: '' });
    }

    return applyTextEdits(raw, edits).trim();
}

function formatExportSpecifier(local, exported, isTypeOnly) {
    const prefix = isTypeOnly ? 'type ' : '';
    return local === exported ? `${prefix}${local}` : `${prefix}${local} as ${exported}`;
}

function collectSyntheticNamespaceMap(sourceFile) {
    const nonSyntheticTopLevelNames = new Set();

    for (const statement of sourceFile.statements) {
        if (isReexportOnlyNamespace(statement)) {
            continue;
        }
        if (isImportDeclaration(statement)) {
            for (const name of getImportBindingNames(statement)) {
                nonSyntheticTopLevelNames.add(name);
            }
            continue;
        }
        for (const name of getTopLevelDeclarationNames(statement)) {
            nonSyntheticTopLevelNames.add(name);
        }
    }

    const syntheticNamespaces = new Map();
    for (const statement of sourceFile.statements) {
        if (!isReexportOnlyNamespace(statement)) {
            continue;
        }
        const name = statement.name.text;
        if (nonSyntheticTopLevelNames.has(name)) {
            continue;
        }

        let entry = syntheticNamespaces.get(name);
        if (!entry) {
            entry = { exported: false, specifiers: [] };
            syntheticNamespaces.set(name, entry);
        }

        if (hasModifier(statement, SyntaxKind.ExportKeyword)) {
            entry.exported = true;
        }

        for (const inner of statement.body.statements) {
            for (const element of inner.exportClause.elements) {
                entry.specifiers.push({
                    local: (element.propertyName ?? element.name).text,
                    exported: element.name.text,
                    isTypeOnly: Boolean(inner.isTypeOnly || element.isTypeOnly),
                });
            }
        }
    }

    return syntheticNamespaces;
}

/**
 * API Extractor does not follow `export { ... }` specifiers inside ambient `declare namespace` blocks
 * when bundling a previously rolled-up package (such as `@qunhe/egs`'s `__INTERNAL__` namespace).
 * Unwrapping re-export-only synthetic namespaces into real sibling module files lets API Extractor
 * trace every member, resolve name collisions, and tree-shake unused declarations natively.
 */
function stageBundledPackage(packageInfo, stagingDir, api) {
    const sourceText = fs.readFileSync(packageInfo.declarationPath, 'utf8');
    return withSourceFile(api, packageInfo.declarationPath, sourceText, sourceFile => {
        if (hasRelativeModuleSpecifiers(sourceFile)) {
            return {
                entryPath: packageInfo.declarationPath,
                dtsFiles: [packageInfo.declarationPath],
            };
        }

        const syntheticNamespaces = collectSyntheticNamespaceMap(sourceFile);
        if (syntheticNamespaces.size === 0) {
            // Always stage single-file bundled declarations outside `node_modules` so TypeScript marks
            // `isExternalLibraryImport = false` and API Extractor actually bundles them even when installed in `node_modules`.
            fs.mkdirSync(stagingDir, { recursive: true });
            const stagedEntryPath = path.join(stagingDir, 'index.d.ts');
            fs.writeFileSync(stagedEntryPath, sourceText);
            return {
                entryPath: stagedEntryPath,
                dtsFiles: [stagedEntryPath],
            };
        }

        fs.mkdirSync(stagingDir, { recursive: true });

        const declarationStatements = [];
        const declarationChunks = [];
        const externalReexports = [];
        const allLocalNames = new Set();
        const topLevelExports = new Map();
        let defaultExportName = null;
        let inlineDefaultExportStatement = null;

        function recordExport(exportedName, localName, isTypeOnly) {
            const existing = topLevelExports.get(exportedName);
            if (existing) {
                if (!isTypeOnly) {
                    existing.isTypeOnly = false;
                    existing.local = localName;
                }
                return;
            }
            topLevelExports.set(exportedName, { local: localName, exported: exportedName, isTypeOnly });
        }

        for (const statement of sourceFile.statements) {
            if (isReexportOnlyNamespace(statement) && syntheticNamespaces.has(statement.name.text)) {
                continue;
            }

            if (isImportDeclaration(statement)) {
                declarationStatements.push(statement);
                declarationChunks.push(statement.getFullText(sourceFile).trim());
                for (const name of getImportBindingNames(statement)) {
                    allLocalNames.add(name);
                }
                continue;
            }

            if (isExportAssignment(statement) && !statement.isExportEquals) {
                if (isIdentifier(statement.expression)) {
                    defaultExportName = statement.expression.text;
                } else {
                    inlineDefaultExportStatement = statement.getFullText(sourceFile).trim();
                }
                continue;
            }

            if (isExportDeclaration(statement)) {
                if (statement.moduleSpecifier) {
                    externalReexports.push(statement.getFullText(sourceFile).trim());
                } else if (statement.exportClause && isNamedExports(statement.exportClause)) {
                    for (const element of statement.exportClause.elements) {
                        const local = (element.propertyName ?? element.name).text;
                        const exported = element.name.text;
                        recordExport(exported, local, Boolean(statement.isTypeOnly || element.isTypeOnly));
                    }
                }
                continue;
            }

            const isExported = hasModifier(statement, SyntaxKind.ExportKeyword);
            const isDefault = hasModifier(statement, SyntaxKind.DefaultKeyword);
            const names = getTopLevelDeclarationNames(statement);

            for (const name of names) {
                allLocalNames.add(name);
                if (isExported && isDefault) {
                    defaultExportName = name;
                } else if (isExported) {
                    recordExport(name, name, false);
                }
            }

            declarationStatements.push(statement);
            declarationChunks.push(stripExportModifiers(statement, sourceFile));
        }

        for (const [nsName, nsInfo] of syntheticNamespaces) {
            if (nsInfo.exported) {
                recordExport(nsName, nsName, false);
            }
        }

        const referencedIds = collectReferencedIdentifiers(declarationStatements);
        const firstStatementInDecls =
            sourceFile.statements.length > 0 && declarationStatements[0] === sourceFile.statements[0];
        const leadingDirectives = firstStatementInDecls ? [] : extractLeadingTripleSlashDirectives(sourceText);

        const declsHeader = [...leadingDirectives];
        const referencedNamespaces = [...syntheticNamespaces.keys()].filter(nsName => referencedIds.has(nsName));
        if (referencedNamespaces.length > 0) {
            declsHeader.push(`import { ${referencedNamespaces.join(', ')} } from './_namespaces.js';`);
        }

        const declsParts = [];
        if (declsHeader.length > 0) {
            declsParts.push(declsHeader.join('\n'));
        }
        declsParts.push(...declarationChunks);
        if (allLocalNames.size > 0) {
            declsParts.push(`export { ${[...allLocalNames].join(', ')} };`);
        } else {
            declsParts.push('export {};');
        }

        const declsPath = path.join(stagingDir, '_declarations.d.ts');
        fs.writeFileSync(declsPath, `${declsParts.join('\n\n')}\n`);

        // Define each synthetic namespace as a single shared AstNamespaceImport in `_namespaces.d.ts`
        // so multiple references (`index.d.ts`, nested namespaces, and `_declarations.d.ts`) resolve to
        // one canonical namespace entity in API Extractor without creating `_2` duplicates.
        const nsRegistryLines = [];
        for (const nsName of syntheticNamespaces.keys()) {
            nsRegistryLines.push(`import * as ${nsName} from './__ns_${nsName}.js';`);
        }
        nsRegistryLines.push(`export { ${[...syntheticNamespaces.keys()].join(', ')} };`);
        const nsRegistryPath = path.join(stagingDir, '_namespaces.d.ts');
        fs.writeFileSync(nsRegistryPath, `${nsRegistryLines.join('\n')}\n`);

        const dtsFiles = [declsPath, nsRegistryPath];

        for (const [nsName, nsInfo] of syntheticNamespaces) {
            const fromDecls = [];
            const fromNamespaces = [];

            for (const spec of nsInfo.specifiers) {
                if (syntheticNamespaces.has(spec.local)) {
                    fromNamespaces.push(formatExportSpecifier(spec.local, spec.exported, spec.isTypeOnly));
                } else {
                    fromDecls.push(formatExportSpecifier(spec.local, spec.exported, spec.isTypeOnly));
                }
            }

            const nsLines = [];
            if (fromDecls.length > 0) {
                nsLines.push(`export { ${fromDecls.join(', ')} } from './_declarations.js';`);
            }
            if (fromNamespaces.length > 0) {
                nsLines.push(`export { ${fromNamespaces.join(', ')} } from './_namespaces.js';`);
            }
            if (nsLines.length === 0) {
                nsLines.push('export {};');
            }

            const nsPath = path.join(stagingDir, `__ns_${nsName}.d.ts`);
            fs.writeFileSync(nsPath, `${nsLines.join('\n')}\n`);
            dtsFiles.push(nsPath);
        }

        const indexLines = [...externalReexports];
        const normalExports = [];
        const namespaceExports = [];

        for (const exp of topLevelExports.values()) {
            if (syntheticNamespaces.has(exp.local)) {
                namespaceExports.push(formatExportSpecifier(exp.local, exp.exported, exp.isTypeOnly));
            } else {
                normalExports.push(formatExportSpecifier(exp.local, exp.exported, exp.isTypeOnly));
            }
        }

        if (normalExports.length > 0) {
            indexLines.push(`export { ${normalExports.join(', ')} } from './_declarations.js';`);
        }
        if (namespaceExports.length > 0) {
            indexLines.push(`export { ${namespaceExports.join(', ')} } from './_namespaces.js';`);
        }

        if (defaultExportName) {
            const defaultFrom = syntheticNamespaces.has(defaultExportName) ? './_namespaces.js' : './_declarations.js';
            indexLines.push(`import { ${defaultExportName} } from '${defaultFrom}';`);
            indexLines.push(`export default ${defaultExportName};`);
        } else if (inlineDefaultExportStatement) {
            indexLines.push(inlineDefaultExportStatement);
        }

        if (indexLines.length === 0) {
            indexLines.push('export {};');
        }

        const indexPath = path.join(stagingDir, 'index.d.ts');
        fs.writeFileSync(indexPath, `${indexLines.join('\n')}\n`);
        dtsFiles.push(indexPath);

        return {
            entryPath: indexPath,
            dtsFiles,
        };
    });
}

export function stageBundledPackages(bundledPackageInfos, apiExtractorDir, api) {
    const ownsApi = !api;
    const activeApi = api ?? new API();
    const staged = new Map();
    const bundledRoot = path.join(apiExtractorDir, 'bundled');

    try {
        for (const packageInfo of bundledPackageInfos) {
            const safeSubdir = packageInfo.name.split('/');
            const stagingDir = path.resolve(bundledRoot, ...safeSubdir);
            staged.set(packageInfo.name, stageBundledPackage(packageInfo, stagingDir, activeApi));
        }
    } finally {
        if (ownsApi) {
            activeApi.close();
        }
    }

    return staged;
}
