import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CliContext } from '../../context/create-context.js';
import { removeLeftoverBinaryLogs } from '../../runtime/mysql-settings.js';
import * as docker from '../docker.js';
import { MysqlService } from './mysql-service.js';

vi.mock('../docker.js', () => ({
    requireDocker: vi.fn(),
    containerIsRunning: vi.fn(),
    removeContainer: vi.fn(),
    createVolume: vi.fn(),
    run: vi.fn(),
    waitForMysql: vi.fn(),
    getContainerLogs: vi.fn(async () => ''),
}));
vi.mock('../../runtime/mysql-settings.js', () => ({ removeLeftoverBinaryLogs: vi.fn() }));

describe('MysqlService.start', () => {
    let generatedDir: string;
    let context: CliContext;
    const service = new MysqlService();

    beforeEach(async () => {
        vi.resetAllMocks();
        generatedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stam-mysql-service-'));
        context = {
            generatedDir,
            verbose: false,
            instance: { name: 'stamhoofd', prefix: '', primary: true, portOffset: 0 },
        } as CliContext;
    });

    afterEach(async () => {
        await fs.rm(generatedDir, { recursive: true, force: true });
    });

    it('waits until a running container answers before it returns', async () => {
        vi.mocked(docker.containerIsRunning).mockResolvedValue(true);

        await expect(service.start(context)).resolves.toEqual({
            message: 'MySQL already running on 127.0.0.1:3307',
        });
        expect(docker.waitForMysql).toHaveBeenCalledWith('stamhoofd-mysql', false);
        expect(docker.run).not.toHaveBeenCalled();
        expect(docker.removeContainer).not.toHaveBeenCalled();
        expect(removeLeftoverBinaryLogs).not.toHaveBeenCalled();
    });

    it('deletes the binary logs an earlier container left once a new one answers', async () => {
        let running = false;
        vi.mocked(docker.containerIsRunning).mockImplementation(async () => running);
        vi.mocked(docker.run).mockImplementation(async () => {
            running = true;
        });

        await expect(service.start(context)).resolves.toEqual({
            message: 'MySQL started on 127.0.0.1:3307',
        });
        expect(removeLeftoverBinaryLogs).toHaveBeenCalledExactlyOnceWith('stamhoofd-mysql');
        expect(vi.mocked(docker.waitForMysql).mock.invocationCallOrder[0]).toBeLessThan(
            vi.mocked(removeLeftoverBinaryLogs).mock.invocationCallOrder[0],
        );
    });

    it('reuses the container another process started when its own start loses the race', async () => {
        let running = false;
        vi.mocked(docker.containerIsRunning).mockImplementation(async () => running);
        vi.mocked(docker.run).mockImplementation(async () => {
            // Another worktree created the container first: the name is taken.
            running = true;
            throw new Error('the container name "stamhoofd-mysql" is already in use');
        });

        await expect(service.start(context)).resolves.toEqual({
            message: 'MySQL already running on 127.0.0.1:3307',
        });
        expect(docker.waitForMysql).toHaveBeenCalledWith('stamhoofd-mysql', false);
        // Only the removal of a stopped container before the start, never the running one.
        expect(docker.removeContainer).toHaveBeenCalledTimes(1);
    });

    it('fails when the container does not run after a failed start', async () => {
        vi.mocked(docker.containerIsRunning).mockResolvedValue(false);
        vi.mocked(docker.run).mockRejectedValue(new Error('no space left'));

        await expect(service.start(context)).rejects.toThrow('no space left');
        expect(docker.waitForMysql).not.toHaveBeenCalled();
    });
});
