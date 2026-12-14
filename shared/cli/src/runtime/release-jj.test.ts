import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertReleaseTag, inspectCheckout } from './checkout.js';
import { releaseVersion } from './release-version.js';
import { increaseStructuresVersion } from './structures-version.js';

describe.skipIf(spawnSync('jj', ['--version']).status !== 0)('JJ releases', () => {
    let root: string;
    let cwd: string;
    const command = (name: string, ...args: string[]) =>
        execFileSync(name, args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
    const git = (...args: string[]) => command('git', ...args);
    const jj = (...args: string[]) => command('jj', ...args);
    const release = (remote = 'origin') => releaseVersion({ cwd, version: '1.1.0', remote });

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'stam-release-'));
        cwd = path.join(root, 'checkout');
        await fs.mkdir(path.join(cwd, 'shared/structures/src'), { recursive: true });
        await fs.writeFile(
            path.join(cwd, 'package.json'),
            '{\n  "private": true,\n  "version": "1.0.0"\n}\n',
        );
        await fs.writeFile(path.join(cwd, 'pnpm-workspace.yaml'), 'packages:\n  - shared/*\n');
        await fs.writeFile(
            path.join(cwd, 'shared/structures/package.json'),
            '{\n  "name": "structures",\n  "version": "1.0.0"\n}\n',
        );
        await fs.writeFile(
            path.join(cwd, 'shared/structures/src/Version.ts'),
            'export const ReleasedVersion = 12;\n',
        );
        await fs.writeFile(
            path.join(cwd, 'field.ts'),
            '@field({ decoder: StringDecoder, ...NextVersion })\nname: string;\n',
        );
        git('init', '--bare', '../origin');
        git('init', '-b', 'main');
        git('config', 'user.name', 'Test');
        git('config', 'user.email', 'test@example.org');
        git('config', 'commit.gpgsign', 'false');
        git('config', 'tag.gpgsign', 'false');
        git('add', '.');
        git('commit', '-m', 'Initial');
        git('remote', 'add', 'origin', path.join(root, 'origin'));
        git('push', '-u', 'origin', 'main');
        jj('git', 'init', '--colocate');
    });

    afterEach(async () => {
        await fs.rm(root, { recursive: true, force: true });
    });

    it('releases the structures bump and leaves a clean checkout at the annotated tag', async () => {
        await increaseStructuresVersion({ cwd });
        await release();
        await assertReleaseTag(cwd, 'v1.1.0');
        const { revision } = await inspectCheckout(cwd);
        expect(git('rev-parse', 'main')).toBe(revision);
        expect(git('--git-dir=../origin', 'rev-parse', 'main')).toBe(revision);
        expect(git('--git-dir=../origin', 'rev-parse', 'v1.1.0^{}')).toBe(revision);
        expect(git('cat-file', '-t', 'v1.1.0')).toBe('tag');
        for (const file of ['package.json', 'shared/structures/package.json']) {
            expect(JSON.parse(git('show', `v1.1.0:${file}`)).version).toBe('1.1.0');
        }
        expect(git('log', '-2', '--format=%s')).toBe('v1.1.0\nIncreased structures to version 13');
    });

    it('rejects unpublished work above the release bookmark', async () => {
        jj('commit', '-m', 'Unrelated');
        await expect(release()).rejects.toThrow('main');
    });

    it('leaves the checkout untouched on a dry run and rejects unsnapshotted edits', async () => {
        const before = await inspectCheckout(cwd);
        await releaseVersion({ cwd, version: '1.1.0', remote: 'origin', dryRun: true });
        expect(await inspectCheckout(cwd)).toEqual(before);
        expect(git('tag')).toBe('');
        await fs.appendFile(path.join(cwd, 'field.ts'), 'pending\n');
        await expect(release()).rejects.toThrow('pending changes');
    });

    it('releases private without moving main or publishing to origin', async () => {
        git('init', '--bare', '../private');
        git('remote', 'add', 'private', path.join(root, 'private'));
        jj('commit', '-m', 'Private change');
        jj('bookmark', 'create', 'private', '-r', '@-');
        await expect(release()).rejects.toThrow('main');
        await release('private');
        const { revision } = await inspectCheckout(cwd);
        expect(git('rev-parse', 'private')).toBe(revision);
        expect(git('--git-dir=../private', 'rev-parse', 'private')).toBe(revision);
        expect(git('--git-dir=../origin', 'tag')).toBe('');
        expect(git('log', '-1', '--format=%s', 'main')).toBe('Initial');
    });

    it('keeps the structures bump and removes the version and tag after rejection', async () => {
        await increaseStructuresVersion({ cwd });
        const before = await inspectCheckout(cwd);
        git('--git-dir=../origin', 'config', 'receive.advertiseAtomic', 'false');
        await expect(release()).rejects.toThrow('git failed');
        expect(await inspectCheckout(cwd)).toEqual(before);
        expect(git('rev-parse', 'main')).toBe(before.revision);
        expect(git('tag')).toBe('');
        expect(git('--git-dir=../origin', 'log', '-1', '--format=%s', 'main')).toBe('Initial');
    });
});
