import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * The `importers` section of the workspace document of a pnpm lockfile: the dependencies of every workspace package.
 * Workspace packages are links there, so the version bumps of a release do not change it.
 */
export function readImporters(lockfile: string): string | null {
    // pnpm-lock.yaml starts with a document for pnpm itself, the workspace is the last document
    const documents = lockfile.split(/^---$/m);
    const lines = documents[documents.length - 1].split('\n');
    const start = lines.indexOf('importers:');
    if (start === -1) {
        return null;
    }

    let end = start + 1;
    while (end < lines.length && (lines[end] === '' || lines[end].startsWith(' '))) {
        end++;
    }
    return lines.slice(start, end).join('\n');
}

async function readFileOrNull(file: string): Promise<string | null> {
    try {
        return await fs.readFile(file, 'utf8');
    } catch {
        return null;
    }
}

/**
 * Throws when the dependencies in `node_modules` do not match `pnpm-lock.yaml`, such as after a pull that added a
 * workspace dependency without `pnpm install`. pnpm keeps a copy of the lockfile it installed in `node_modules/.pnpm`.
 */
export async function assertInstalledDependencies(rootDir: string): Promise<void> {
    const lockfile = await readFileOrNull(path.join(rootDir, 'pnpm-lock.yaml'));
    if (lockfile === null) {
        return;
    }

    const installed = await readFileOrNull(
        path.join(rootDir, 'node_modules', '.pnpm', 'lock.yaml'),
    );
    if (installed === null || readImporters(installed) !== readImporters(lockfile)) {
        throw new Error(
            'The installed dependencies do not match pnpm-lock.yaml. Run "pnpm install".',
        );
    }
}
