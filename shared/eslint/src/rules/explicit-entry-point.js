import path from 'node:path';
import { isEntryPoint } from './helpers/entry-points.js';

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Require the entry points of a library to list every public name.',
        },
        schema: [],
        messages: {
            exportAll: 'List the public names instead of re-exporting everything from \'{{source}}\'. An entry point shows the whole public API, and adding to it should be a visible change.',
        },
    },
    create(context) {
        if (!isEntryPoint(path.resolve(context.cwd, context.filename))) {
            return {};
        }

        return {
            ExportAllDeclaration(node) {
                context.report({ node, messageId: 'exportAll', data: { source: String(node.source.value) } });
            },
        };
    },
};
