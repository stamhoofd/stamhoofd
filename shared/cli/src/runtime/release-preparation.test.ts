import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getProjectPath } from '../context/project-path.js';
import {
    prepareTranslations,
    recordTranslationsPrepared,
    translationsPrepared,
} from './release-preparation.js';
import { increaseStructuresVersion } from './structures-version.js';
import { translate } from './translate.js';
import { confirm } from './ux.js';

vi.mock('../context/project-path.js', () => ({ getProjectPath: vi.fn() }));
vi.mock('./translate.js', () => ({ translate: vi.fn() }));
vi.mock('./prompts.js', () => ({ requireInteractive: vi.fn() }));
vi.mock('./ux.js', async (original) => ({
    ...(await original<typeof import('./ux.js')>()),
    confirm: vi.fn(),
}));

describe('translation preparation', () => {
    let cwd: string;
    const pendingField = '@field({ decoder: StringDecoder, ...NextVersion })\nname: string;\n';
    const command = (name: string, ...args: string[]) =>
        execFileSync(name, args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
    const git = (...args: string[]) => command('git', ...args);
    const writeFile = async (file: string, content: string) => {
        const filePath = path.join(cwd, file);
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        await fs.writeFile(filePath, content);
    };

    beforeEach(async () => {
        vi.resetAllMocks();
        cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'release-preparation-'));
        vi.mocked(getProjectPath).mockReturnValue(cwd);
        git('init', '-b', 'main');
        git('config', 'user.name', 'Test');
        git('config', 'user.email', 'test@example.org');
        git('config', 'commit.gpgsign', 'false');
        await writeFile('shared/structures/src/Version.ts', 'export const ReleasedVersion = 12;\n');
        await writeFile('field.ts', pendingField);
        await writeFile('source.ts', "$t('Opslaan');\n");
        git('add', '.');
        git('commit', '-m', 'Initial');
    });

    afterEach(async () => {
        await fs.rm(cwd, { recursive: true, force: true });
    });

    it('commits rewritten source and new locales without pushing', async () => {
        vi.mocked(translate).mockImplementationOnce(async (options) => {
            await writeFile('source.ts', "$t('new-key');\n");
            options?.onSourceWrite?.(path.join(cwd, 'source.ts'));
            await writeFile('shared/locales/src/en.json', '{"new-key":"Save"}\n');
        });

        await prepareTranslations(cwd, 'main', true);

        expect(translate).toHaveBeenCalledOnce();
        expect(confirm).not.toHaveBeenCalled();
        expect(git('log', '-1', '--format=%s')).toBe('Prepared translations for release');
        expect(git('show', 'HEAD:source.ts')).toBe("$t('new-key');");
        expect(git('show', 'HEAD:shared/locales/src/en.json')).toBe('{"new-key":"Save"}');
        expect(git('status', '--porcelain')).toBe('');
        expect(await translationsPrepared(cwd)).toBe(true);
    });

    it('keeps generated edits unstaged and records no receipt when approval is declined', async () => {
        vi.mocked(translate).mockImplementationOnce(async (options) => {
            await writeFile('source.ts', "$t('new-key');\n");
            options?.onSourceWrite?.(path.join(cwd, 'source.ts'));
        });
        vi.mocked(confirm).mockResolvedValue(false);

        await expect(prepareTranslations(cwd, 'main', false)).rejects.toThrow('cancelled');

        expect(git('log', '-1', '--format=%s')).toBe('Initial');
        expect(git('diff', '--cached', '--name-only')).toBe('');
        expect(git('diff', '--name-only')).toBe('source.ts');
        expect(await translationsPrepared(cwd)).toBe(false);
    });

    it('rejects pre-existing staged changes before invoking translation', async () => {
        await writeFile('unrelated.ts', 'export {};\n');
        git('add', 'unrelated.ts');

        await expect(prepareTranslations(cwd, 'main', true)).rejects.toThrow('pending changes');

        expect(translate).not.toHaveBeenCalled();
        expect(git('diff', '--cached', '--name-only')).toBe('unrelated.ts');
    });

    it('stops before staging when unrelated files change during translation', async () => {
        vi.mocked(translate).mockImplementationOnce(async () => {
            await writeFile('field.ts', 'Unrelated\n');
            await writeFile('source.ts', "$t('new-key');\n");
        });

        await expect(prepareTranslations(cwd, 'main', true)).rejects.toThrow('Unexpected files');

        expect(git('log', '-1', '--format=%s')).toBe('Initial');
        expect(git('diff', '--cached', '--name-only')).toBe('');
    });

    it('records a no-op and invalidates it when the HEAD tree changes until explicitly refreshed', async () => {
        expect(await translationsPrepared(cwd)).toBe(false);
        await prepareTranslations(cwd, 'main', true);
        expect(git('log', '-1', '--format=%s')).toBe('Initial');
        expect(await translationsPrepared(cwd)).toBe(true);

        await writeFile('unrelated.md', 'Unrelated\n');
        git('add', 'unrelated.md');
        await increaseStructuresVersion({ cwd, force: true });
        expect(git('diff', '--cached', '--name-only')).toBe('unrelated.md');
        expect(git('diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).toBe(
            'field.ts\nshared/structures/src/Version.ts',
        );
        expect(await translationsPrepared(cwd)).toBe(false);

        await recordTranslationsPrepared(cwd);
        expect(await translationsPrepared(cwd)).toBe(true);
        expect(git('config', '--local', '--get-all', 'stamhoofd-release.translatedTree')).toBe(
            git('rev-parse', 'HEAD^{tree}'),
        );
    });

    it.skipIf(spawnSync('jj', ['--version']).status !== 0)(
        'advances only the specified JJ bookmark',
        async () => {
            const initial = git('rev-parse', 'main');
            git('branch', 'private');
            command('jj', 'git', 'init', '--colocate');
            vi.mocked(translate).mockImplementationOnce(async (options) => {
                await writeFile('source.ts', "$t('new-key');\n");
                options?.onSourceWrite?.(path.join(cwd, 'source.ts'));
            });

            await prepareTranslations(cwd, 'private', true);

            expect(git('rev-parse', 'main')).toBe(initial);
            expect(git('rev-parse', 'private')).toBe(git('rev-parse', 'HEAD'));
            expect(git('show', 'HEAD:source.ts')).toBe("$t('new-key');");
            expect(await translationsPrepared(cwd)).toBe(true);
        },
    );
});
