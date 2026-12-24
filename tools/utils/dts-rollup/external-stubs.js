import fs from 'node:fs';
import path from 'node:path';
import { API } from 'typescript/sync';
import {
    SyntaxKind,
    isArrayBindingPattern,
    isBindingElement,
    isClassLikeDeclaration,
    isConditionalTypeNode,
    isExportDeclaration,
    isExpressionWithTypeArguments,
    isExternalModuleReference,
    isHeritageClause,
    isIdentifier,
    isImportDeclaration,
    isImportEqualsDeclaration,
    isImportTypeNode,
    isInferTypeNode,
    isLiteralTypeNode,
    isMappedTypeNode,
    isModuleBlock,
    isModuleDeclaration,
    isNamedExports,
    isNamedImports,
    isNamespaceImport,
    isObjectBindingPattern,
    isPropertyAccessExpression,
    isQualifiedName,
    isStringLiteral,
    isTypeQueryNode,
    isTypeReferenceNode,
} from 'typescript/ast';
import {
    IDENTIFIER_REGEXP,
    applyTextEdits,
    getTopLevelDeclarationNames,
    hasModifier,
    isExternalModuleName,
    toRelativeTsPath,
    withSourceFile,
} from './text-edits.js';

const GENERIC_PARAMS =
    '<T = any, T1 = any, T2 = any, T3 = any, T4 = any, T5 = any, T6 = any, T7 = any, T8 = any, T9 = any>';

function shouldStubExternalModuleName(moduleName, bundledPackageSet) {
    return isExternalModuleName(moduleName) && !bundledPackageSet.has(moduleName);
}

function createStubNode() {
    return {
        children: new Map(),
    };
}

function getModuleStub(moduleStubs, moduleName) {
    let moduleStub = moduleStubs.get(moduleName);
    if (!moduleStub) {
        moduleStub = {
            defaultExport: null,
            exports: new Map(),
        };
        moduleStubs.set(moduleName, moduleStub);
    }
    return moduleStub;
}

function ensureStubPath(childrenMap, parts) {
    let currentMap = childrenMap;
    for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (!IDENTIFIER_REGEXP.test(part) || (i === 0 && part === 'default')) {
            return;
        }
        let node = currentMap.get(part);
        if (!node) {
            node = createStubNode();
            currentMap.set(part, node);
        }
        currentMap = node.children;
    }
}

function ensureDefaultStubPath(moduleStub, memberParts = []) {
    if (!moduleStub.defaultExport) {
        moduleStub.defaultExport = createStubNode();
    }
    if (memberParts.length > 0) {
        ensureStubPath(moduleStub.defaultExport.children, memberParts);
    }
}

function getQualifiedNameParts(node) {
    if (isIdentifier(node)) {
        return [node.text];
    }
    if (isQualifiedName(node)) {
        const leftParts = getQualifiedNameParts(node.left);
        return leftParts.length > 0 ? [...leftParts, node.right.text] : [];
    }
    if (isPropertyAccessExpression(node)) {
        const exprParts = getQualifiedNameParts(node.expression);
        return exprParts.length > 0 ? [...exprParts, node.name.text] : [];
    }
    return [];
}

function getLeftmostIdentifier(node) {
    let current = node;
    while (current) {
        if (isIdentifier(current)) {
            return current;
        }
        if (isQualifiedName(current)) {
            current = current.left;
        } else if (isPropertyAccessExpression(current)) {
            current = current.expression;
        } else {
            return undefined;
        }
    }
    return undefined;
}

function collectExternalImports(sourceFile, moduleStubs, bundledPackageSet) {
    const importedLocals = new Map();

    for (const statement of sourceFile.statements) {
        if (!isImportDeclaration(statement) || !isStringLiteral(statement.moduleSpecifier)) {
            continue;
        }

        const moduleName = statement.moduleSpecifier.text;
        if (!shouldStubExternalModuleName(moduleName, bundledPackageSet)) {
            continue;
        }

        const moduleStub = getModuleStub(moduleStubs, moduleName);
        const importClause = statement.importClause;

        if (importClause?.name) {
            ensureDefaultStubPath(moduleStub);
            importedLocals.set(importClause.name.text, {
                moduleName,
                kind: 'default',
            });
        }

        const namedBindings = importClause?.namedBindings;
        if (namedBindings && isNamespaceImport(namedBindings)) {
            importedLocals.set(namedBindings.name.text, {
                moduleName,
                kind: 'namespace',
            });
        } else if (namedBindings && isNamedImports(namedBindings)) {
            for (const element of namedBindings.elements) {
                const exportName = (element.propertyName ?? element.name).text;
                ensureStubPath(moduleStub.exports, [exportName]);
                importedLocals.set(element.name.text, {
                    moduleName,
                    kind: 'named',
                    exportName,
                });
            }
        }
    }

    return importedLocals;
}

function expandAliasedParts(parts, aliases) {
    if (parts.length === 0) {
        return parts;
    }
    const visited = new Set();
    let current = parts;
    while (current.length > 0 && aliases.has(current[0]) && !visited.has(current[0])) {
        visited.add(current[0]);
        current = [...aliases.get(current[0]).parts, ...current.slice(1)];
    }
    return current;
}

function collectNamesFromBindingName(name, targetSet) {
    if (!name) {
        return;
    }
    if (isIdentifier(name)) {
        targetSet.add(name.text);
        return;
    }
    if (isObjectBindingPattern(name) || isArrayBindingPattern(name)) {
        for (const element of name.elements) {
            if (isBindingElement(element)) {
                collectNamesFromBindingName(element.name, targetSet);
            }
        }
    }
}

function extendSet(baseSet, extraNames) {
    if (extraNames.length === 0) {
        return baseSet;
    }
    const next = new Set(baseSet);
    for (const name of extraNames) {
        next.add(name);
    }
    return next;
}

function collectInferTypeParameterNames(node, target) {
    if (isInferTypeNode(node)) {
        target.push(node.typeParameter.name.text);
    }
    node.forEachChild(child => collectInferTypeParameterNames(child, target));
}

function getStatementRemovalRange(sourceText, statement) {
    let start = statement.getFullStart();
    let end = statement.getEnd();

    // Preserve any preceding blank lines/comments by starting at the line containing the statement token.
    const tokenStart = statement.getStart();
    const lineStart = sourceText.lastIndexOf('\n', tokenStart - 1);
    start = lineStart === -1 ? 0 : lineStart + 1;

    // Consume trailing horizontal whitespace and a single line ending.
    while (end < sourceText.length && (sourceText[end] === ' ' || sourceText[end] === '\t')) {
        end += 1;
    }
    if (sourceText[end] === '\r' && sourceText[end + 1] === '\n') {
        end += 2;
    } else if (sourceText[end] === '\n') {
        end += 1;
    }

    return { start, end };
}

function rewriteExternalImportEquals(sourceFile, sourceText, aliases, aliasStatements) {
    const edits = [];
    const editedStarts = new Set();

    for (const statement of aliasStatements) {
        const range = getStatementRemovalRange(sourceText, statement);
        edits.push({ start: range.start, end: range.end, text: '' });
    }

    function maybeRewriteIdentifier(identifier, shadowedSet) {
        if (!identifier || shadowedSet.has(identifier.text)) {
            return;
        }
        const alias = aliases.get(identifier.text);
        if (!alias) {
            return;
        }
        const start = identifier.getStart(sourceFile);
        if (editedStarts.has(start)) {
            return;
        }
        editedStarts.add(start);
        edits.push({
            start,
            end: identifier.getEnd(),
            text: alias.replacement,
        });
    }

    function visit(node, shadowedTypes, shadowedValues) {
        if (aliasStatements.has(node)) {
            return;
        }

        if (isTypeReferenceNode(node)) {
            maybeRewriteIdentifier(getLeftmostIdentifier(node.typeName), shadowedTypes);
        } else if (isTypeQueryNode(node)) {
            maybeRewriteIdentifier(getLeftmostIdentifier(node.exprName), shadowedValues);
        } else if (isExpressionWithTypeArguments(node)) {
            const isHeritageExtendsInClass =
                node.parent &&
                isHeritageClause(node.parent) &&
                node.parent.token === SyntaxKind.ExtendsKeyword &&
                node.parent.parent &&
                isClassLikeDeclaration(node.parent.parent);
            const shadowed = isHeritageExtendsInClass ? shadowedValues : shadowedTypes;
            maybeRewriteIdentifier(getLeftmostIdentifier(node.expression), shadowed);
        } else if (
            isPropertyAccessExpression(node) &&
            !(node.parent && isPropertyAccessExpression(node.parent) && node.parent.expression === node) &&
            !(node.parent && isExpressionWithTypeArguments(node.parent) && node.parent.expression === node)
        ) {
            maybeRewriteIdentifier(getLeftmostIdentifier(node), shadowedValues);
        }

        let nextTypes = shadowedTypes;
        let nextValues = shadowedValues;

        if ('typeParameters' in node && Array.isArray(node.typeParameters) && node.typeParameters.length > 0) {
            const typeParamNames = node.typeParameters.map(tp => tp.name.text);
            nextTypes = extendSet(nextTypes, typeParamNames);
        }

        if ('parameters' in node && Array.isArray(node.parameters) && node.parameters.length > 0) {
            const paramNames = new Set();
            for (const param of node.parameters) {
                collectNamesFromBindingName(param.name, paramNames);
            }
            nextValues = extendSet(nextValues, [...paramNames]);
        }

        if (isMappedTypeNode(node)) {
            nextTypes = extendSet(nextTypes, [node.typeParameter.name.text]);
        }

        if (isConditionalTypeNode(node)) {
            visit(node.checkType, nextTypes, nextValues);
            visit(node.extendsType, nextTypes, nextValues);
            const inferredNames = [];
            collectInferTypeParameterNames(node.extendsType, inferredNames);
            visit(node.trueType, extendSet(nextTypes, inferredNames), nextValues);
            visit(node.falseType, nextTypes, nextValues);
            return;
        }

        if (isModuleDeclaration(node) && node.body && isModuleBlock(node.body)) {
            const localNames = [];
            for (const stmt of node.body.statements) {
                localNames.push(...getTopLevelDeclarationNames(stmt));
            }
            nextTypes = extendSet(nextTypes, localNames);
            nextValues = extendSet(nextValues, localNames);
        }

        node.forEachChild(child => visit(child, nextTypes, nextValues));
    }

    visit(sourceFile, new Set(), new Set());

    return applyTextEdits(sourceText, edits);
}

function scanDtsFileForStubs(filePath, moduleStubs, bundledPackageSet, normalizeImportEquals, api) {
    const sourceText = fs.readFileSync(filePath, 'utf8');
    return withSourceFile(api, filePath, sourceText, sourceFile => {
        const importedLocals = collectExternalImports(sourceFile, moduleStubs, bundledPackageSet);
        const aliases = new Map();
        const aliasStatements = new Set();

        function trackQualifiedParts(rawParts) {
            const parts = expandAliasedParts(rawParts, aliases);
            if (parts.length < 2) {
                return;
            }

            const imported = importedLocals.get(parts[0]);
            if (!imported) {
                return;
            }

            const moduleStub = getModuleStub(moduleStubs, imported.moduleName);
            if (imported.kind === 'namespace') {
                ensureStubPath(moduleStub.exports, parts.slice(1));
            } else if (imported.kind === 'named') {
                ensureStubPath(moduleStub.exports, [imported.exportName, ...parts.slice(1)]);
            } else if (imported.kind === 'default') {
                ensureDefaultStubPath(moduleStub, parts.slice(1));
            }
        }

        function visit(node) {
            if (isExportDeclaration(node) && node.moduleSpecifier && isStringLiteral(node.moduleSpecifier)) {
                const moduleName = node.moduleSpecifier.text;
                if (shouldStubExternalModuleName(moduleName, bundledPackageSet)) {
                    const moduleStub = getModuleStub(moduleStubs, moduleName);
                    const exportClause = node.exportClause;
                    if (exportClause && isNamedExports(exportClause)) {
                        for (const element of exportClause.elements) {
                            const exportName = (element.propertyName ?? element.name).text;
                            ensureStubPath(moduleStub.exports, [exportName]);
                        }
                    }
                }
            } else if (isImportEqualsDeclaration(node) && !isExternalModuleReference(node.moduleReference)) {
                const rawParts = getQualifiedNameParts(node.moduleReference);
                const resolvedParts = expandAliasedParts(rawParts, aliases);
                if (
                    normalizeImportEquals &&
                    node.parent === sourceFile &&
                    !hasModifier(node, SyntaxKind.ExportKeyword) &&
                    resolvedParts.length > 1 &&
                    importedLocals.has(resolvedParts[0])
                ) {
                    aliases.set(node.name.text, {
                        parts: resolvedParts,
                        replacement: resolvedParts.join('.'),
                    });
                    aliasStatements.add(node);
                }
                trackQualifiedParts(resolvedParts);
            } else if (isExpressionWithTypeArguments(node)) {
                trackQualifiedParts(getQualifiedNameParts(node.expression));
            } else if (isTypeQueryNode(node)) {
                trackQualifiedParts(getQualifiedNameParts(node.exprName));
            } else if (isTypeReferenceNode(node)) {
                trackQualifiedParts(getQualifiedNameParts(node.typeName));
            } else if (
                isPropertyAccessExpression(node) &&
                !(node.parent && isPropertyAccessExpression(node.parent) && node.parent.expression === node)
            ) {
                trackQualifiedParts(getQualifiedNameParts(node));
            } else if (
                isImportTypeNode(node) &&
                isLiteralTypeNode(node.argument) &&
                isStringLiteral(node.argument.literal)
            ) {
                const moduleName = node.argument.literal.text;
                if (shouldStubExternalModuleName(moduleName, bundledPackageSet)) {
                    const moduleStub = getModuleStub(moduleStubs, moduleName);
                    if (node.qualifier) {
                        const parts = getQualifiedNameParts(node.qualifier);
                        if (parts.length > 0) {
                            ensureStubPath(moduleStub.exports, parts);
                        }
                    }
                }
            }

            node.forEachChild(visit);
        }

        visit(sourceFile);

        if (normalizeImportEquals && aliases.size > 0) {
            const rewritten = rewriteExternalImportEquals(sourceFile, sourceText, aliases, aliasStatements);
            return { originalText: sourceText, rewrittenText: rewritten };
        }

        return null;
    });
}

function renderStubMembers(childrenMap, indent = '') {
    const lines = [];
    const sortedEntries = [...childrenMap.entries()].sort(([a], [b]) => a.localeCompare(b));

    for (const [name, node] of sortedEntries) {
        lines.push(`${indent}export class ${name}${GENERIC_PARAMS} {}`);
        if (node.children.size > 0) {
            lines.push(`${indent}export namespace ${name} {`);
            lines.push(...renderStubMembers(node.children, `${indent}    `));
            lines.push(`${indent}}`);
        }
    }

    return lines;
}

export function renderModuleStub(moduleStub) {
    const lines = ['// Generated by egs-build for API Extractor only.', ''];

    if (moduleStub.defaultExport) {
        lines.push(`declare class _default${GENERIC_PARAMS} {}`);
        if (moduleStub.defaultExport.children.size > 0) {
            lines.push('declare namespace _default {');
            lines.push(...renderStubMembers(moduleStub.defaultExport.children, '    '));
            lines.push('}');
        }
        lines.push('export default _default;');
    }

    lines.push(...renderStubMembers(moduleStub.exports));

    if (!moduleStub.defaultExport && moduleStub.exports.size === 0) {
        lines.push('export {};');
    }

    return `${lines.join('\n')}\n`;
}

export function prepareExternalStubsAndNormalize({
    projectDtsFiles,
    bundledDtsFiles,
    bundledPackageNames,
    apiExtractorDir,
    stubsDir,
    api,
}) {
    const ownsApi = !api;
    const activeApi = api ?? new API();
    const bundledPackageSet = new Set(bundledPackageNames);
    const moduleStubs = new Map();
    const normalizedOriginals = new Map();

    try {
        for (const filePath of projectDtsFiles) {
            const result = scanDtsFileForStubs(filePath, moduleStubs, bundledPackageSet, true, activeApi);
            if (result && result.rewrittenText !== result.originalText) {
                normalizedOriginals.set(filePath, result.originalText);
                fs.writeFileSync(filePath, result.rewrittenText);
            }
        }

        for (const filePath of bundledDtsFiles) {
            scanDtsFileForStubs(filePath, moduleStubs, bundledPackageSet, false, activeApi);
        }
    } finally {
        if (ownsApi) {
            activeApi.close();
        }
    }

    const stubPaths = {};
    for (const [moduleName, moduleStub] of moduleStubs) {
        const stubPath = path.resolve(stubsDir, ...moduleName.split('/'), 'index.d.ts');
        fs.mkdirSync(path.dirname(stubPath), { recursive: true });
        fs.writeFileSync(stubPath, renderModuleStub(moduleStub));
        stubPaths[moduleName] = [toRelativeTsPath(path.relative(apiExtractorDir, stubPath))];
    }

    return {
        stubPaths,
        normalizedOriginals,
    };
}
