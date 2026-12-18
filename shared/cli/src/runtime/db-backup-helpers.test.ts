import { afterEach, describe, expect, it, vi } from 'vitest';
import { MysqlMode } from '../config/mysql-mode.js';
import { requireMysqlContainer, sharedMysqlNotice } from './db-backup-helpers.js';

describe('requireMysqlContainer', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it.each(['stam db backup', 'stam db restore'])(
        'refuses %s in the local MySQL mode, which has no data volume',
        (command) => {
            vi.stubEnv('STAMHOOFD_MYSQL_MODE', 'local');

            expect(() => requireMysqlContainer(command)).toThrow(
                `\`${command}\` copies the data volume of the MySQL container`,
            );
        },
    );

    it.each(['shared', 'per-run'])('allows the %s mode', (mode) => {
        vi.stubEnv('STAMHOOFD_MYSQL_MODE', mode);

        expect(() => requireMysqlContainer('stam db backup')).not.toThrow();
    });
});

describe('sharedMysqlNotice', () => {
    it('warns that other worktrees lose the shared container during a backup', () => {
        const notice = sharedMysqlNotice({ mode: MysqlMode.Shared }, 'backup');

        expect(notice).toContain('tests of other worktrees that use stamhoofd-mysql fail');
        expect(notice).not.toContain('replaces their databases');
    });

    it('also warns that a restore replaces their databases', () => {
        expect(sharedMysqlNotice({ mode: MysqlMode.Shared }, 'restore')).toContain(
            'The restore also replaces their databases.',
        );
    });

    it('says nothing in the per-run mode', () => {
        expect(sharedMysqlNotice({ mode: MysqlMode.PerRun }, 'restore')).toBeUndefined();
    });
});
