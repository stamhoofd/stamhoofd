import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertInstalledDependencies } from './installed-dependencies.js';

const pnpmDocument = `---
lockfileVersion: '9.0'

importers:

  .:
    packageManagerDependencies:
      pnpm:
        specifier: 12.26.0
        version: 12.26.0

packages:
`;

function workspaceDocument(options: { componentsDependencies: string[]; version?: string }) {
    return `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true

importers:

  frontend/shared/components:
    dependencies:
${options.componentsDependencies.map((name) => `      '${name}':\n        specifier: workspace:*\n        version: link:../../../packages/common/${name.split('-')[1]}`).join('\n')}

packages:

  vue@${options.version ?? '3.5.47'}:
    resolution: {integrity: sha512-test}
`;
}

describe('assertInstalledDependencies', () => {
    let rootDir: string;

    beforeEach(async () => {
        rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stamhoofd-cli-installed-'));
        await fs.mkdir(path.join(rootDir, 'node_modules', '.pnpm'), { recursive: true });
    });

    afterEach(async () => {
        await fs.rm(rootDir, { recursive: true, force: true });
    });

    async function writeLockfiles(lockfile: string, installed: string) {
        await fs.writeFile(path.join(rootDir, 'pnpm-lock.yaml'), lockfile);
        await fs.writeFile(path.join(rootDir, 'node_modules', '.pnpm', 'lock.yaml'), installed);
    }

    it('accepts an install of the same dependencies, also when other sections differ', async () => {
        await writeLockfiles(
            pnpmDocument +
                '---\n' +
                workspaceDocument({ componentsDependencies: ['@stamhoofd/common-errors'] }),
            workspaceDocument({
                componentsDependencies: ['@stamhoofd/common-errors'],
                version: '3.5.46',
            }),
        );

        await expect(assertInstalledDependencies(rootDir)).resolves.toBeUndefined();
    });

    it('asks for pnpm install after a pull that added a workspace dependency', async () => {
        await writeLockfiles(
            pnpmDocument +
                '---\n' +
                workspaceDocument({
                    componentsDependencies: [
                        '@stamhoofd/common-errors',
                        '@stamhoofd/common-filters',
                    ],
                }),
            workspaceDocument({ componentsDependencies: ['@stamhoofd/common-errors'] }),
        );

        await expect(assertInstalledDependencies(rootDir)).rejects.toThrow('Run "pnpm install"');
    });

    it('asks for pnpm install without an installed lockfile', async () => {
        await fs.writeFile(
            path.join(rootDir, 'pnpm-lock.yaml'),
            workspaceDocument({ componentsDependencies: [] }),
        );

        await expect(assertInstalledDependencies(rootDir)).rejects.toThrow('Run "pnpm install"');
    });

    it('checks nothing without a lockfile', async () => {
        await expect(assertInstalledDependencies(rootDir)).resolves.toBeUndefined();
    });
});
