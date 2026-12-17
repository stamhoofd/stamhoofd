import path from 'node:path';
import { findPackageJson, getApprovedDependencies } from './helpers/approved-dependencies.js';
import { importSourceVisitors } from './helpers/import-sources.js';
import { getImportedPackageName } from './helpers/package-name.js';

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Only allow imports of the packages listed in "stamhoofd.approvedDependencies" of the package.json, for packages that must stay isolated.',
        },
        schema: [],
        messages: {
            notApproved: '\'{{packageName}}\' is not an approved dependency of {{name}}. This package must stay isolated: only add it to "stamhoofd.approvedDependencies" in its package.json after approval.',
        },
    },
    create(context) {
        const packageJson = findPackageJson(path.resolve(context.cwd, context.filename));
        const approved = packageJson ? getApprovedDependencies(packageJson) : null;
        if (!approved) {
            return {};
        }
        const allowed = new Set([packageJson.name, ...approved.dependencies, ...approved.devDependencies]);

        return importSourceVisitors((source) => {
            // node:fs, virtual:vite-module...
            if (/^[a-z]+:/.test(source.value)) {
                return;
            }
            const packageName = getImportedPackageName(source.value);
            if (packageName && !allowed.has(packageName)) {
                context.report({
                    node: source,
                    messageId: 'notApproved',
                    data: { packageName, name: packageJson.name },
                });
            }
        });
    },
};
