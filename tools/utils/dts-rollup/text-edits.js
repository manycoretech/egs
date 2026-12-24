import path from 'node:path';
import {
    canHaveModifiers,
    isClassDeclaration,
    isEnumDeclaration,
    isFunctionDeclaration,
    isIdentifier,
    isInterfaceDeclaration,
    isModuleDeclaration,
    isNamedImports,
    isNamespaceImport,
    isTypeAliasDeclaration,
    isVariableStatement,
} from 'typescript/ast';

export const IDENTIFIER_REGEXP = /^[$A-Z_a-z][$0-9A-Z_a-z]*$/;

export function toPosixPath(filePath) {
    return filePath.replace(/\\/g, '/');
}

export function toRelativeTsPath(filePath) {
    const posix = toPosixPath(filePath);
    if (posix.startsWith('.') || path.isAbsolute(posix)) {
        return posix;
    }
    return `./${posix}`;
}

export function withSourceFile(api, fileName, sourceText, callback) {
    const retained = api.createSourceFile(fileName, sourceText);
    try {
        return callback(retained.sourceFile);
    } finally {
        retained.dispose();
    }
}

export function isExternalModuleName(moduleName) {
    return !moduleName.startsWith('.') && !path.isAbsolute(moduleName);
}

export function isPlainObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function deepMerge(base, override) {
    if (!isPlainObject(base) || !isPlainObject(override)) {
        return override === undefined ? base : override;
    }

    const result = { ...base };
    for (const [key, value] of Object.entries(override)) {
        if (value === undefined) {
            continue;
        }
        result[key] = isPlainObject(result[key]) && isPlainObject(value) ? deepMerge(result[key], value) : value;
    }
    return result;
}

export function applyTextEdits(sourceText, edits) {
    if (edits.length === 0) {
        return sourceText;
    }

    const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
    let lastStart = Infinity;
    let output = sourceText;

    for (const edit of sorted) {
        if (edit.end > lastStart) {
            throw new Error(
                `Overlapping text edits detected: [${edit.start}, ${edit.end}] overlaps [${lastStart}, ...]`,
            );
        }
        output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
        lastStart = edit.start;
    }

    return output;
}

export function findModifier(node, syntaxKind) {
    if (!canHaveModifiers(node)) {
        return undefined;
    }
    return node.getModifiers()?.find(modifier => modifier.kind === syntaxKind);
}

export function hasModifier(node, syntaxKind) {
    return findModifier(node, syntaxKind) !== undefined;
}

export function getTopLevelDeclarationNames(node) {
    if (
        isClassDeclaration(node) ||
        isInterfaceDeclaration(node) ||
        isTypeAliasDeclaration(node) ||
        isEnumDeclaration(node) ||
        isFunctionDeclaration(node) ||
        isModuleDeclaration(node)
    ) {
        return node.name && isIdentifier(node.name) ? [node.name.text] : [];
    }

    if (isVariableStatement(node)) {
        return node.declarationList.declarations
            .map(declaration => declaration.name)
            .filter(isIdentifier)
            .map(name => name.text);
    }

    return [];
}

export function getImportBindingNames(statement) {
    const names = [];
    const importClause = statement.importClause;
    if (!importClause) {
        return names;
    }

    if (importClause.name) {
        names.push(importClause.name.text);
    }

    const namedBindings = importClause.namedBindings;
    if (namedBindings && isNamespaceImport(namedBindings)) {
        names.push(namedBindings.name.text);
    } else if (namedBindings && isNamedImports(namedBindings)) {
        for (const element of namedBindings.elements) {
            names.push(element.name.text);
        }
    }

    return names;
}

export function isInsideDirectory(filePath, dirPath) {
    const relative = path.relative(path.resolve(dirPath), path.resolve(filePath));
    return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}
