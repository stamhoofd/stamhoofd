import path from 'node:path';
import { findUndocumented } from './helpers/documentation.js';
import { isEntryPoint } from './helpers/entry-points.js';

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Require TSDoc on everything the entry points of a library export, wherever it is declared.',
        },
        schema: [],
        messages: {
            undocumented: '\'{{name}}\' is part of the public API and has no TSDoc. Document it where it is declared.',
            undocumentedMember: '\'{{name}}.{{member}}\' is part of the public API and has no TSDoc. Document it where it is declared.',
        },
    },
    create(context) {
        const filename = path.resolve(context.cwd, context.filename);

        if (!isEntryPoint(filename)) {
            return {};
        }

        return {
            Program(node) {
                // Report on the line that makes the name public.
                const exportNodes = new Map();

                for (const statement of node.body) {
                    if (statement.type !== 'ExportNamedDeclaration') {
                        continue;
                    }

                    for (const specifier of statement.specifiers) {
                        exportNodes.set(specifier.exported.name ?? specifier.exported.value, specifier);
                    }

                    const declaration = statement.declaration;

                    if (declaration?.id) {
                        exportNodes.set(declaration.id.name, declaration.id);
                    }

                    for (const declarator of declaration?.declarations ?? []) {
                        if (declarator.id.type === 'Identifier') {
                            exportNodes.set(declarator.id.name, declarator.id);
                        }
                    }
                }

                for (const { name, member } of findUndocumented(filename, context.sourceCode.text)) {
                    const target = exportNodes.get(name);

                    context.report({
                        node: target ?? node,
                        ...(target ? {} : { loc: { line: 1, column: 0 } }),
                        messageId: member === undefined ? 'undocumented' : 'undocumentedMember',
                        data: { name, member },
                    });
                }
            },
        };
    },
};
