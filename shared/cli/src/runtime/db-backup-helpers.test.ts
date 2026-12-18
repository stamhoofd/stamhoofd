import { afterEach, describe, expect, it, vi } from 'vitest';
import { requireMysqlContainer } from './db-backup-helpers.js';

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
