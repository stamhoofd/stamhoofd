import { execFileSync, spawnSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertReleaseVersionAvailable, inspectReleaseCheckout } from './release-checkout.js';

describe('inspectReleaseCheckout', () => {
    let root: string;
    let cwd: string;

    const command = (name: string, args: string[], directory = cwd) =>
        execFileSync(name, args, { cwd: directory, encoding: 'utf8', stdio: 'pipe' }).trim();
    const git = (...args: string[]) => command('git', args);
    const inspect = () => inspectReleaseCheckout(cwd, 'origin', '1.1.0');

    beforeEach(async () => {
        root = await mkdtemp(path.join(tmpdir(), 'stam-release-checkout-'));
        cwd = path.join(root, 'checkout');
        await mkdir(cwd);
        git('init', '-b', 'main');
        git('config', 'user.name', 'Test');
        git('config', 'user.email', 'test@example.org');
        git('config', 'commit.gpgsign', 'false');
        git('config', 'tag.gpgsign', 'false');
        await writeFile(path.join(cwd, 'package.json'), '{"version": "1.1.0"}\n');
        git('add', 'package.json');
        git('commit', '-m', 'Initial');
        git('clone', '--bare', '.', '../origin');
        git('remote', 'add', 'origin', '../origin');
    });

    afterEach(async () => {
        await rm(root, { recursive: true, force: true });
    });

    it('reports an untagged checkout and allows a local branch ahead of the remote', async () => {
        await expect(inspect()).resolves.toEqual({
            branch: 'main',
            revision: git('rev-parse', 'HEAD'),
            tagged: false,
            localTag: false,
            atTag: false,
            ahead: false,
        });
        git('commit', '--allow-empty', '-m', 'Structures bump');
        git('tag', 'v1.1.0');

        await expect(inspect()).resolves.toMatchObject({ tagged: false, atTag: true, ahead: true });
        await expect(assertReleaseVersionAvailable(cwd, 'origin', '1.1.0')).rejects.toThrow(
            'already exists locally',
        );
    });

    it('peels the remote annotated tag without installing it locally', async () => {
        git('tag', '--annotate', 'v1.1.0', '-m', 'Public release');
        git('--git-dir=../origin', 'fetch', '.', 'refs/tags/v1.1.0:refs/tags/v1.1.0');

        await expect(inspect()).resolves.toMatchObject({ tagged: true, atTag: true, ahead: false });
        git('tag', '--delete', 'v1.1.0');
        await expect(inspect()).resolves.toMatchObject({
            tagged: true,
            localTag: false,
            atTag: true,
            ahead: false,
        });
        expect(git('tag', '--list')).toBe('');
        git('commit', '--allow-empty', '-m', 'After the release');
        await expect(inspect()).resolves.toMatchObject({ tagged: true, atTag: false, ahead: true });
    });

    it('rejects a local tag that differs from the advertised tag', async () => {
        git('tag', '--annotate', 'v1.1.0', '-m', 'Public release');
        git('--git-dir=../origin', 'fetch', '.', 'refs/tags/v1.1.0:refs/tags/v1.1.0');
        git('tag', '--force', '--annotate', 'v1.1.0', '-m', 'Different annotation');

        await expect(inspect()).rejects.toThrow('Local tag v1.1.0 does not match origin');
    });

    it('uses the remote branch even with a stale tracking ref, without updating refs', async () => {
        git('update-ref', 'refs/remotes/origin/main', 'HEAD');
        git('clone', '../origin', '../peer');
        const peer = (...args: string[]) => command('git', args, path.join(root, 'peer'));
        peer(
            '-c',
            'user.name=Test',
            '-c',
            'user.email=test@example.org',
            '-c',
            'commit.gpgsign=false',
            'commit',
            '--allow-empty',
            '-m',
            'Remote commit',
        );
        git('--git-dir=../origin', 'fetch', '../peer', 'refs/heads/main:refs/heads/main');
        const refs = git('show-ref');
        const remoteRevision = peer('rev-parse', 'HEAD');

        await expect(inspect()).rejects.toThrow('is behind or has diverged');
        expect(git('show-ref')).toBe(refs);
        expect(git('rev-parse', 'FETCH_HEAD')).toBe(remoteRevision);
    });

    it('checks both release remotes for an available version', async () => {
        git('branch', 'private');
        git('tag', 'v1.1.0');
        git('clone', '--bare', '--branch', 'private', '.', '../private');
        git('remote', 'add', 'private', '../private');
        git('tag', '--delete', 'v1.1.0');

        await expect(inspect()).resolves.toMatchObject({ tagged: false, atTag: false });
        await expect(assertReleaseVersionAvailable(cwd, 'origin', '1.1.0')).rejects.toThrow(
            'already exists on private',
        );
        await expect(
            assertReleaseVersionAvailable(cwd, 'origin', '1.2.0'),
        ).resolves.toBeUndefined();

        await expect(inspectReleaseCheckout(cwd, 'private', '1.1.0')).rejects.toThrow(
            'Only private is released to private',
        );
        git('checkout', 'private');
        await expect(inspectReleaseCheckout(cwd, 'private', '1.1.0')).resolves.toMatchObject({
            branch: 'private',
            tagged: true,
            atTag: true,
            ahead: false,
        });
    });

    it.skipIf(spawnSync('jj', ['--version']).status !== 0)(
        'validates a colocated JJ bookmark and rejects edits without snapshotting',
        async () => {
            const jj = (...args: string[]) => command('jj', args);
            const operation = () =>
                jj('--ignore-working-copy', 'op', 'log', '--no-graph', '-n1', '-T', 'id');
            jj('git', 'init', '--colocate');
            jj('commit', '-m', 'Structures bump');
            jj('bookmark', 'set', 'main', '-r', '@-');
            const refs = git('show-ref');
            const before = operation();

            await expect(inspect()).resolves.toMatchObject({
                branch: 'main',
                revision: git('rev-parse', 'HEAD'),
                ahead: true,
            });
            expect(git('show-ref')).toBe(refs);
            expect(operation()).toBe(before);

            await appendFile(path.join(cwd, 'package.json'), '\n');
            await expect(inspect()).rejects.toThrow('pending changes');
            expect(operation()).toBe(before);

            jj('restore');
            jj('commit', '-m', 'Unrelated');
            await expect(inspect()).rejects.toThrow('directly above main');
        },
    );
});
