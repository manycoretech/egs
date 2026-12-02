import ts from 'typescript';
import { applyTextEdits, findModifier, getTopLevelDeclarationNames } from './text-edits.js';

const TYPED_ARRAY_VIEW_NAMES = new Set([
    'ArrayBufferView',
    'DataView',
    'Int8Array',
    'Uint8Array',
    'Uint8ClampedArray',
    'Int16Array',
    'Uint16Array',
    'Int32Array',
    'Uint32Array',
    'Float16Array',
    'Float32Array',
    'Float64Array',
    'BigInt64Array',
    'BigUint64Array',
]);

function isDefaultArrayBufferLikeTypeArg(node) {
    if (!ts.isTypeReferenceNode(node) || !ts.isIdentifier(node.typeName)) {
        return false;
    }
    if (!TYPED_ARRAY_VIEW_NAMES.has(node.typeName.text)) {
        return false;
    }
    if (!node.typeArguments || node.typeArguments.length !== 1) {
        return false;
    }
    const arg = node.typeArguments[0];
    return (
        ts.isTypeReferenceNode(arg) &&
        !arg.typeArguments &&
        ts.isIdentifier(arg.typeName) &&
        arg.typeName.text === 'ArrayBufferLike'
    );
}

function collectArrayBufferLikeEdits(sourceFile, edits) {
    function visit(node) {
        if (isDefaultArrayBufferLikeTypeArg(node)) {
            edits.push({
                start: node.typeName.getEnd(),
                end: node.getEnd(),
                text: '',
            });
            return;
        }
        ts.forEachChild(node, visit);
    }

    visit(sourceFile);
}

function getModifierRemovalEnd(sourceText, modifierEnd) {
    let end = modifierEnd;
    while (end < sourceText.length && (sourceText[end] === ' ' || sourceText[end] === '\t')) {
        end += 1;
    }
    return end;
}

function findExportKeywordEnd(sourceFile, exportDeclaration) {
    const start = exportDeclaration.getStart(sourceFile);
    return start + 'export'.length;
}

function collectTypeOnlyExportEdits(sourceFile, sourceText, typeOnlyExportNames, edits) {
    const inlineStrippedNames = new Set();

    for (const statement of sourceFile.statements) {
        if (ts.isExportAssignment(statement)) {
            if (
                !statement.isExportEquals &&
                typeOnlyExportNames.has('default') &&
                ts.isIdentifier(statement.expression)
            ) {
                edits.push({
                    start: statement.getStart(sourceFile),
                    end: statement.getEnd(),
                    text: `export type { ${statement.expression.text} as default };`,
                });
            }
            continue;
        }

        if (ts.isExportDeclaration(statement)) {
            if (
                statement.isTypeOnly ||
                statement.moduleSpecifier ||
                !statement.exportClause ||
                !ts.isNamedExports(statement.exportClause)
            ) {
                continue;
            }

            const elements = statement.exportClause.elements;
            if (elements.length === 0) {
                continue;
            }

            const matching = elements.filter(el => !el.isTypeOnly && typeOnlyExportNames.has(el.name.text));
            if (matching.length === 0) {
                continue;
            }

            const hasExistingTypeSpecifier = elements.some(el => el.isTypeOnly);
            if (!hasExistingTypeSpecifier && matching.length === elements.length) {
                const insertPos = findExportKeywordEnd(sourceFile, statement);
                edits.push({
                    start: insertPos,
                    end: insertPos,
                    text: ' type',
                });
            } else {
                for (const element of matching) {
                    const insertPos = element.getStart(sourceFile);
                    edits.push({
                        start: insertPos,
                        end: insertPos,
                        text: 'type ',
                    });
                }
            }
            continue;
        }

        const exportModifier = findModifier(statement, ts.SyntaxKind.ExportKeyword);
        if (!exportModifier) {
            continue;
        }

        const defaultModifier = findModifier(statement, ts.SyntaxKind.DefaultKeyword);
        const names = getTopLevelDeclarationNames(statement);

        if (defaultModifier && typeOnlyExportNames.has('default') && names.length === 1) {
            const name = names[0];
            edits.push({
                start: exportModifier.getStart(sourceFile),
                end: getModifierRemovalEnd(sourceText, exportModifier.getEnd()),
                text: '',
            });
            edits.push({
                start: defaultModifier.getStart(sourceFile),
                end: getModifierRemovalEnd(sourceText, defaultModifier.getEnd()),
                text: '',
            });
            inlineStrippedNames.add(`${name} as default`);
            continue;
        }

        const matchingNames = names.filter(name => typeOnlyExportNames.has(name));
        if (matchingNames.length === 0) {
            continue;
        }

        edits.push({
            start: exportModifier.getStart(sourceFile),
            end: getModifierRemovalEnd(sourceText, exportModifier.getEnd()),
            text: '',
        });

        for (const name of matchingNames) {
            inlineStrippedNames.add(name);
        }
    }

    return [...inlineStrippedNames];
}

export function postProcessRollupDts(content, typeOnlyExportNames = new Set()) {
    const sourceFile = ts.createSourceFile('rollup.d.ts', content, ts.ScriptTarget.Latest, true);
    const edits = [];

    collectArrayBufferLikeEdits(sourceFile, edits);

    const inlineStrippedNames =
        typeOnlyExportNames.size > 0 ? collectTypeOnlyExportEdits(sourceFile, content, typeOnlyExportNames, edits) : [];

    let output = applyTextEdits(content, edits);

    if (inlineStrippedNames.length > 0) {
        const suffix = output.endsWith('\n') ? '' : '\n';
        output += `${suffix}\nexport type {\n    ${inlineStrippedNames.join(',\n    ')}\n}\n`;
    }

    return output;
}
