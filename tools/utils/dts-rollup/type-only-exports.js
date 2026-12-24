import path from 'node:path';
import { API, SymbolFlags, flattenDiagnosticMessage } from 'typescript/sync';
import {
    SyntaxKind,
    isClassDeclaration,
    isEnumDeclaration,
    isExportAssignment,
    isExportDeclaration,
    isExternalModuleReference,
    isFunctionDeclaration,
    isIdentifier,
    isImportDeclaration,
    isImportEqualsDeclaration,
    isInterfaceDeclaration,
    isModuleDeclaration,
    isNamedExports,
    isNamedImports,
    isNamespaceExport,
    isNamespaceImport,
    isSourceFile,
    isStringLiteralLikeNode,
    isTypeAliasDeclaration,
    isVariableStatement,
} from 'typescript/ast';
import { getTopLevelDeclarationNames, hasModifier, isInsideDirectory } from './text-edits.js';

function mergeExportInfo(targetMap, exportName, incoming) {
    const existing = targetMap.get(exportName);
    if (!existing) {
        targetMap.set(exportName, { ...incoming });
        return;
    }

    existing.isValueExport = existing.isValueExport || incoming.isValueExport;
    existing.targetHasValue = existing.targetHasValue || incoming.targetHasValue;
    existing.isExternal = existing.isExternal && incoming.isExternal;
}

function getDeclarationHasValue(statement, checker) {
    if (
        isClassDeclaration(statement) ||
        isEnumDeclaration(statement) ||
        isFunctionDeclaration(statement) ||
        isVariableStatement(statement)
    ) {
        return true;
    }

    if (isInterfaceDeclaration(statement) || isTypeAliasDeclaration(statement)) {
        return false;
    }

    if (isModuleDeclaration(statement) && statement.name && isIdentifier(statement.name)) {
        const symbol = checker.getSymbolAtLocation(statement.name);
        return Boolean(symbol && symbol.flags & SymbolFlags.Value);
    }

    return false;
}

function resolveTargetSourceFile(moduleSpecifierNode, checker) {
    const moduleSymbol = checker.getSymbolAtLocation(moduleSpecifierNode);
    if (!moduleSymbol) {
        return undefined;
    }

    if (moduleSymbol.valueDeclaration?.kind === SyntaxKind.SourceFile) {
        const valueDecl = moduleSymbol.valueDeclaration.resolve();
        if (valueDecl && isSourceFile(valueDecl)) {
            return valueDecl;
        }
    }

    for (const declHandle of moduleSymbol.declarations) {
        if (declHandle.kind !== SyntaxKind.SourceFile) {
            continue;
        }
        const decl = declHandle.resolve();
        if (decl && isSourceFile(decl)) {
            return decl;
        }
    }

    return undefined;
}

function collectLocalImports(sourceFile, checker, stubsDir) {
    const localImports = new Map();

    for (const statement of sourceFile.statements) {
        if (isImportDeclaration(statement) && statement.importClause) {
            const clauseTypeOnly = statement.importClause.phaseModifier === SyntaxKind.TypeKeyword;
            const targetSf = resolveTargetSourceFile(statement.moduleSpecifier, checker);
            const isStub = !targetSf || isInsideDirectory(targetSf.fileName, stubsDir);

            if (statement.importClause.name) {
                localImports.set(statement.importClause.name.text, {
                    kind: 'default',
                    isTypeOnly: clauseTypeOnly,
                    targetSf,
                    isStub,
                });
            }

            const namedBindings = statement.importClause.namedBindings;
            if (namedBindings && isNamespaceImport(namedBindings)) {
                localImports.set(namedBindings.name.text, {
                    kind: 'namespace',
                    isTypeOnly: clauseTypeOnly,
                    targetSf,
                    isStub,
                });
            } else if (namedBindings && isNamedImports(namedBindings)) {
                for (const element of namedBindings.elements) {
                    const exportName = (element.propertyName ?? element.name).text;
                    localImports.set(element.name.text, {
                        kind: 'named',
                        exportName,
                        isTypeOnly: Boolean(clauseTypeOnly || element.isTypeOnly),
                        targetSf,
                        isStub,
                    });
                }
            }
        } else if (isImportEqualsDeclaration(statement)) {
            const isTypeOnly = Boolean(statement.isTypeOnly);
            if (isExternalModuleReference(statement.moduleReference)) {
                const expr = statement.moduleReference.expression;
                const targetSf = isStringLiteralLikeNode(expr) ? resolveTargetSourceFile(expr, checker) : undefined;
                const isStub = !targetSf || isInsideDirectory(targetSf.fileName, stubsDir);
                localImports.set(statement.name.text, {
                    kind: 'equals',
                    isTypeOnly,
                    targetSf,
                    isStub,
                });
            } else {
                localImports.set(statement.name.text, {
                    kind: 'equals',
                    isTypeOnly,
                    targetSf: undefined,
                    isStub: true,
                });
            }
        }
    }

    return localImports;
}

function collectLocalDeclarations(sourceFile, checker) {
    const localDeclarations = new Map();

    for (const statement of sourceFile.statements) {
        const names = getTopLevelDeclarationNames(statement);
        if (names.length === 0) {
            continue;
        }
        const hasValue = getDeclarationHasValue(statement, checker);
        for (const name of names) {
            localDeclarations.set(name, Boolean(localDeclarations.get(name) || hasValue));
        }
    }

    return localDeclarations;
}

/**
 * Automatically detects all top-level entry-point exports that are exported solely as types
 * (via `export type`, `export { type ... }`, `export type *`, `import type` + `export`, etc.)
 * while targeting a value-carrying symbol (class, enum, function, variable, value namespace,
 * or external re-export). Works around https://github.com/microsoft/rushstack/issues/3616.
 */
export function detectTypeOnlyExports(tsconfigPath, entryFilePath, stubsDir, api = undefined) {
    const ownsApi = !api;
    const activeApi = api ?? new API();

    try {
        const parsedConfig = activeApi.parseConfigFile(tsconfigPath);
        if (parsedConfig.errors?.length) {
            const errorText = parsedConfig.errors.map(err => flattenDiagnosticMessage(err, '\n')).join('\n');
            throw new Error(`Failed to read temporary tsconfig "${tsconfigPath}": ${errorText}`);
        }

        const program = activeApi.createProgram(parsedConfig.fileNames, parsedConfig.options);
        try {
            const normalizedEntryPath = path.resolve(entryFilePath);
            let entrySourceFile = program.getSourceFile(normalizedEntryPath);
            if (!entrySourceFile) {
                const matchedName = program
                    .getSourceFileNames()
                    .find(fileName => path.resolve(fileName) === normalizedEntryPath);
                if (matchedName) {
                    entrySourceFile = program.getSourceFile(matchedName);
                }
            }

            if (!entrySourceFile) {
                throw new Error(`Unable to locate entry declaration file "${entryFilePath}" in TypeScript program.`);
            }

            const checker = program.getProject().checker;
            const moduleExportCache = new Map();
            const inProgress = new Set();

            function analyzeModuleExports(sourceFile) {
                const cacheKey = path.resolve(sourceFile.fileName);
                if (moduleExportCache.has(cacheKey)) {
                    return moduleExportCache.get(cacheKey);
                }
                if (inProgress.has(cacheKey)) {
                    return new Map();
                }
                inProgress.add(cacheKey);

                const localImports = collectLocalImports(sourceFile, checker, stubsDir);
                const localDeclarations = collectLocalDeclarations(sourceFile, checker);
                const explicitExports = new Map();
                const starExports = new Map();

                function resolveLocalBinding(localName, edgeTypeOnly) {
                    if (localDeclarations.has(localName)) {
                        const hasValue = localDeclarations.get(localName);
                        return {
                            isValueExport: !edgeTypeOnly && hasValue,
                            targetHasValue: hasValue,
                            isExternal: false,
                        };
                    }

                    const imported = localImports.get(localName);
                    if (!imported) {
                        return null;
                    }

                    const effectiveTypeOnly = edgeTypeOnly || imported.isTypeOnly;

                    if (imported.kind === 'namespace') {
                        return {
                            isValueExport: !effectiveTypeOnly,
                            targetHasValue: true,
                            isExternal: imported.isStub,
                        };
                    }

                    if (imported.kind === 'equals') {
                        return {
                            isValueExport: !effectiveTypeOnly,
                            targetHasValue: true,
                            isExternal: imported.isStub,
                        };
                    }

                    if (imported.isStub || !imported.targetSf) {
                        return {
                            isValueExport: !effectiveTypeOnly,
                            targetHasValue: true,
                            isExternal: true,
                        };
                    }

                    const importedName = imported.kind === 'default' ? 'default' : imported.exportName;
                    const targetInfo = analyzeModuleExports(imported.targetSf).get(importedName);
                    if (!targetInfo) {
                        return null;
                    }

                    return {
                        isValueExport: !effectiveTypeOnly && targetInfo.isValueExport,
                        targetHasValue: targetInfo.targetHasValue,
                        isExternal: targetInfo.isExternal,
                    };
                }

                // First pass: explicit exports in this module (they shadow `export *` exports).
                for (const statement of sourceFile.statements) {
                    if (isExportAssignment(statement)) {
                        if (statement.isExportEquals) {
                            continue;
                        }
                        if (isIdentifier(statement.expression)) {
                            const resolved = resolveLocalBinding(statement.expression.text, false);
                            if (resolved) {
                                mergeExportInfo(explicitExports, 'default', resolved);
                            }
                        } else {
                            mergeExportInfo(explicitExports, 'default', {
                                isValueExport: true,
                                targetHasValue: true,
                                isExternal: false,
                            });
                        }
                        continue;
                    }

                    if (isExportDeclaration(statement)) {
                        if (!statement.exportClause) {
                            // Handled in second pass (`export [type] * from '...'`).
                            continue;
                        }

                        if (isNamespaceExport(statement.exportClause)) {
                            const targetSf = statement.moduleSpecifier
                                ? resolveTargetSourceFile(statement.moduleSpecifier, checker)
                                : undefined;
                            const isStub = !targetSf || isInsideDirectory(targetSf.fileName, stubsDir);
                            mergeExportInfo(explicitExports, statement.exportClause.name.text, {
                                isValueExport: !statement.isTypeOnly,
                                targetHasValue: true,
                                isExternal: isStub,
                            });
                            continue;
                        }

                        if (isNamedExports(statement.exportClause)) {
                            if (statement.moduleSpecifier) {
                                const targetSf = resolveTargetSourceFile(statement.moduleSpecifier, checker);
                                const isStub = !targetSf || isInsideDirectory(targetSf.fileName, stubsDir);
                                const targetExports = !isStub && targetSf ? analyzeModuleExports(targetSf) : null;

                                for (const element of statement.exportClause.elements) {
                                    const origName = (element.propertyName ?? element.name).text;
                                    const exportedName = element.name.text;
                                    const edgeTypeOnly = Boolean(statement.isTypeOnly || element.isTypeOnly);

                                    if (!targetExports) {
                                        mergeExportInfo(explicitExports, exportedName, {
                                            isValueExport: !edgeTypeOnly,
                                            targetHasValue: true,
                                            isExternal: true,
                                        });
                                    } else {
                                        const targetInfo = targetExports.get(origName);
                                        if (targetInfo) {
                                            mergeExportInfo(explicitExports, exportedName, {
                                                isValueExport: !edgeTypeOnly && targetInfo.isValueExport,
                                                targetHasValue: targetInfo.targetHasValue,
                                                isExternal: targetInfo.isExternal,
                                            });
                                        }
                                    }
                                }
                            } else {
                                for (const element of statement.exportClause.elements) {
                                    const localName = (element.propertyName ?? element.name).text;
                                    const exportedName = element.name.text;
                                    const edgeTypeOnly = Boolean(statement.isTypeOnly || element.isTypeOnly);
                                    const resolved = resolveLocalBinding(localName, edgeTypeOnly);
                                    if (resolved) {
                                        mergeExportInfo(explicitExports, exportedName, resolved);
                                    }
                                }
                            }
                        }
                        continue;
                    }

                    if (hasModifier(statement, SyntaxKind.ExportKeyword)) {
                        const hasValue = getDeclarationHasValue(statement, checker);
                        const info = {
                            isValueExport: hasValue,
                            targetHasValue: hasValue,
                            isExternal: false,
                        };
                        if (hasModifier(statement, SyntaxKind.DefaultKeyword)) {
                            mergeExportInfo(explicitExports, 'default', info);
                        } else {
                            for (const name of getTopLevelDeclarationNames(statement)) {
                                mergeExportInfo(explicitExports, name, info);
                            }
                        }
                    }
                }

                // Second pass: `export [type] * from '...'` statements (excluding `default` and shadowed names).
                for (const statement of sourceFile.statements) {
                    if (!isExportDeclaration(statement) || statement.exportClause || !statement.moduleSpecifier) {
                        continue;
                    }

                    const targetSf = resolveTargetSourceFile(statement.moduleSpecifier, checker);
                    if (!targetSf || isInsideDirectory(targetSf.fileName, stubsDir)) {
                        continue;
                    }

                    const targetExports = analyzeModuleExports(targetSf);
                    for (const [exportName, info] of targetExports) {
                        if (exportName === 'default' || explicitExports.has(exportName)) {
                            continue;
                        }
                        mergeExportInfo(starExports, exportName, {
                            isValueExport: !statement.isTypeOnly && info.isValueExport,
                            targetHasValue: info.targetHasValue,
                            isExternal: info.isExternal,
                        });
                    }
                }

                const combined = new Map(explicitExports);
                for (const [exportName, info] of starExports) {
                    if (!combined.has(exportName)) {
                        combined.set(exportName, info);
                    }
                }

                inProgress.delete(cacheKey);
                moduleExportCache.set(cacheKey, combined);
                return combined;
            }

            const entryExports = analyzeModuleExports(entrySourceFile);
            const typeOnlyExports = new Set();

            for (const [exportName, info] of entryExports) {
                if (!info.isValueExport && info.targetHasValue) {
                    typeOnlyExports.add(exportName);
                }
            }

            return typeOnlyExports;
        } finally {
            program.dispose();
        }
    } finally {
        if (ownsApi) {
            activeApi.close();
        }
    }
}
