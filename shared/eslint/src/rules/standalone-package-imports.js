import path from 'node:path';
import { repositoryRoot } from '../ownership.js';
import { importSourceVisitors } from './helpers/import-sources.js';
import { getImportedPackageName, isAllowedStandaloneDependency } from './helpers/package-name.js';

function isInStandalonePackage(filename) {
    const relative = path.relative(repositoryRoot, filename);
    return relative.startsWith(`packages${path.sep}`);
}

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Forbid libraries in /packages from importing @stamhoofd packages outside /packages.',
        },
        schema: [],
        messages: {
            standalonePackageImport: 'Do not import \'{{specifier}}\' here. Libraries in /packages are standalone and published for external use, so they can only depend on other libraries in /packages (@stamhoofd/common-*, @stamhoofd/node-* or @stamhoofd/browser-*).',
        },
    },
    create(context) {
        const filename = path.resolve(context.cwd, context.filename);
        if (!isInStandalonePackage(filename)) {
            return {};
        }

        return importSourceVisitors((source) => {
            const packageName = getImportedPackageName(source.value);
            if (packageName && !isAllowedStandaloneDependency(packageName)) {
                context.report({
                    node: source,
                    messageId: 'standalonePackageImport',
                    data: { specifier: source.value },
                });
            }
        });
    },
};
