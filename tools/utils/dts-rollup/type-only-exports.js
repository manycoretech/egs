import path from 'node:path';
import ts from 'typescript';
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
        ts.isClassDeclaration(statement) ||
        ts.isEnumDeclaration(statement) ||
        ts.isFunctionDeclaration(statement) ||
        ts.isVariableStatement(statement)
    ) {
        return true;
    }

    if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) {
        return false;
    }

    if (ts.isModuleDeclaration(statement) && statement.name && ts.isIdentifier(statement.name)) {
        const symbol = checker.getSymbolAtLocation(statement.name);
        return Boolean(symbol && symbol.flags & ts.SymbolFlags.Value);
    }

    return false;
}

function resolveTargetSourceFile(moduleSpecifierNode, checker) {
    const moduleSymbol = checker.getSymbolAtLocation(moduleSpecifierNode);
    if (!moduleSymbol) {
        return undefined;
    }

    if (moduleSymbol.valueDeclaration && ts.isSourceFile(moduleSymbol.valueDeclaration)) {
        return moduleSymbol.valueDeclaration;
    }

    return moduleSymbol.declarations?.find(ts.isSourceFile);
}

function collectLocalImports(sourceFile, checker, stubsDir) {
    const localImports = new Map();

    for (const statement of sourceFile.statements) {
        if (ts.isImportDeclaration(statement) && statement.importClause) {
            const clauseTypeOnly = Boolean(statement.importClause.isTypeOnly);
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
            if (namedBindings && ts.isNamespaceImport(namedBindings)) {
                localImports.set(namedBindings.name.text, {
                    kind: 'namespace',
                    isTypeOnly: clauseTypeOnly,
                    targetSf,
                    isStub,
                });
            } else if (namedBindings && ts.isNamedImports(namedBindings)) {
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
        } else if (ts.isImportEqualsDeclaration(statement)) {
            const isTypeOnly = Boolean(statement.isTypeOnly);
            if (ts.isExternalModuleReference(statement.moduleReference)) {
                const expr = statement.moduleReference.expression;
                const targetSf = ts.isStringLiteralLike(expr) ? resolveTargetSourceFile(expr, checker) : undefined;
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
export function detectTypeOnlyExports(tsconfigPath, entryFilePath, stubsDir) {
    const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    if (configFile.error) {
        throw new Error(
            `Failed to read temporary tsconfig "${tsconfigPath}": ${ts.flattenDiagnosticMessageText(configFile.error.messageText, '\n')}`,
        );
    }

    const parsedConfig = ts.parseJsonConfigFileContent(configFile.config, ts.sys, path.dirname(tsconfigPath));
    const program = ts.createProgram({
        rootNames: parsedConfig.fileNames,
        options: parsedConfig.options,
    });

    const normalizedEntryPath = path.resolve(entryFilePath);
    const entrySourceFile =
        program.getSourceFile(entryFilePath) ??
        program.getSourceFiles().find(sf => path.resolve(sf.fileName) === normalizedEntryPath);

    if (!entrySourceFile) {
        throw new Error(`Unable to locate entry declaration file "${entryFilePath}" in TypeScript program.`);
    }

    const checker = program.getTypeChecker();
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
            if (ts.isExportAssignment(statement)) {
                if (statement.isExportEquals) {
                    continue;
                }
                if (ts.isIdentifier(statement.expression)) {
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

            if (ts.isExportDeclaration(statement)) {
                if (!statement.exportClause) {
                    // Handled in second pass (`export [type] * from '...'`).
                    continue;
                }

                if (ts.isNamespaceExport(statement.exportClause)) {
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

                if (ts.isNamedExports(statement.exportClause)) {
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

            if (hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
                const hasValue = getDeclarationHasValue(statement, checker);
                const info = {
                    isValueExport: hasValue,
                    targetHasValue: hasValue,
                    isExternal: false,
                };
                if (hasModifier(statement, ts.SyntaxKind.DefaultKeyword)) {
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
            if (!ts.isExportDeclaration(statement) || statement.exportClause || !statement.moduleSpecifier) {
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
}
