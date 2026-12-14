import path from 'node:path';
import { findPackageExports } from './helpers/entry-points.js';

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Require the package.json of a library to list its entry points.',
        },
        schema: [],
        messages: {
            missingExports: 'The package.json of this package has no "exports", so every file can be imported. List the entry points.',
            wildcardExports: 'The "exports" of this package holds the wildcard \'{{pattern}}\', which makes every matching file importable. List the entry points instead.',
        },
    },
    create(context) {
        const filename = path.resolve(context.cwd, context.filename);
        const exports = findPackageExports(filename);

        // Reported in the entry points, where the public API is read. A package that has none
        // reports it in every file, so that it cannot go unnoticed.
        if (exports === null || (exports.entryPoints.length > 0 && !exports.entryPoints.includes(filename))) {
            return {};
        }

        return {
            Program(node) {
                const loc = { line: 1, column: 0 };

                if (!exports.hasExports) {
                    context.report({ node, loc, messageId: 'missingExports' });
                }

                for (const pattern of exports.wildcards) {
                    context.report({ node, loc, messageId: 'wildcardExports', data: { pattern } });
                }
            },
        };
    },
};
