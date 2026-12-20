import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isPortListening } from '../../runtime/port-probe.js';
import { LocalMysqlService } from './local-mysql-service.js';

vi.mock('../../runtime/port-probe.js', () => ({ isPortListening: vi.fn() }));

describe('LocalMysqlService', () => {
    const service = new LocalMysqlService({ port: 3310, user: 'me', password: 'secret' });

    beforeEach(() => {
        vi.mocked(isPortListening).mockReset();
    });

    it('fails to start with instructions when nothing listens, as stam does not start it', async () => {
        vi.mocked(isPortListening).mockResolvedValue(false);

        await expect(service.start()).rejects.toThrow('No MySQL is listening on 127.0.0.1:3310');
        expect(isPortListening).toHaveBeenCalledWith(3310);
    });

    it('starts by checking that it listens', async () => {
        vi.mocked(isPortListening).mockResolvedValue(true);

        await expect(service.start()).resolves.toEqual({
            message: 'Using the local MySQL on 127.0.0.1:3310',
        });
    });

    it('leaves it running when stopped', async () => {
        await expect(service.stop()).resolves.toContain('Left the local MySQL on 127.0.0.1:3310');
        expect(isPortListening).not.toHaveBeenCalled();
    });

    it('does not show the password', async () => {
        vi.mocked(isPortListening).mockResolvedValue(true);

        expect((await service.status()).login).toBe('me / ***');
        expect(new LocalMysqlService({ port: 3306, user: 'root', password: '' }).getLogin()).toBe(
            'root / (no password)',
        );
    });
});
