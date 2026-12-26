import type { ListObjectsCommand } from '@aws-sdk/client-s3';
import {
    DeleteObjectCommand,
    HeadObjectCommand,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3';
import { Database } from '@stamhoofd/node-database';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { backupBinlogs, cleanBinaryLogBackups } from './backup.js';

vi.mock('@stamhoofd/node-database', () => ({ Database: { select: vi.fn() } }));

const now = new Date(2026, 5, 1, 12);
const folder = 'backups/binlogs/';

function createKey(number: number, suffix = '') {
    return folder + 'binlog.' + number.toString().padStart(10, '0') + suffix + '.gz.enc';
}

function daysAgo(days: number) {
    return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

/**
 * Object storage with these files, that lists them by name in pages of 1000.
 */
function mockStorage(files: { key: string; lastModified: Date }[]) {
    const deleted: string[] = [];
    vi.spyOn(S3Client.prototype, 'send').mockImplementation(((
        command: ListObjectsCommand | DeleteObjectCommand,
    ) => {
        if (command instanceof DeleteObjectCommand) {
            deleted.push(command.input.Key!);
            return Promise.resolve({});
        }
        const { Marker, Prefix } = command.input;
        const remaining = files
            .filter((f) => f.key.startsWith(Prefix!) && (!Marker || f.key > Marker))
            .sort((a, b) => (a.key < b.key ? -1 : 1));
        const page = remaining.slice(0, 1000);
        return Promise.resolve({
            Contents: page.map((f) => ({ Key: f.key, LastModified: f.lastModified, Size: 1 })),
            NextMarker: remaining.length > page.length ? page[page.length - 1].key : undefined,
        });
    }) as any);
    return deleted;
}

describe('cleanBinaryLogBackups', () => {
    beforeEach(() => {
        vi.useFakeTimers({ now, toFake: ['Date'] });
        vi.stubGlobal('STAMHOOFD', {
            objectStoragePath: 'backups',
            SPACES_BUCKET: 'bucket',
            SPACES_ENDPOINT: 'storage.example.com',
            SPACES_KEY: 'key',
            SPACES_SECRET: 'secret',
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    test('deletes the binary logs older than 91 days', async () => {
        const deleted = mockStorage([
            { key: createKey(1), lastModified: daysAgo(120) },
            { key: createKey(2), lastModified: daysAgo(91.5) },
            { key: createKey(3), lastModified: daysAgo(89) },
            { key: createKey(4, '.partial'), lastModified: now },
        ]);

        await cleanBinaryLogBackups();

        expect(deleted).toEqual([createKey(1), createKey(2)]);
    });

    test('keeps the binary logs a bit longer than the 90 days of the full backups', async () => {
        const deleted = mockStorage([{ key: createKey(1), lastModified: daysAgo(90.5) }]);

        await cleanBinaryLogBackups();

        expect(deleted).toEqual([]);
    });

    test('keeps every binary log of the last 90 days, also when there are many', async () => {
        const deleted = mockStorage(
            Array.from({ length: 3500 }, (_, i) => ({
                key: createKey(i + 1),
                lastModified: daysAgo(89),
            })),
        );

        await cleanBinaryLogBackups();

        expect(deleted).toEqual([]);
    });

    test('ignores other files', async () => {
        const deleted = mockStorage([
            { key: folder + 'other.enc', lastModified: daysAgo(200) },
            { key: folder + 'binlog.index', lastModified: daysAgo(200) },
        ]);

        await cleanBinaryLogBackups();

        expect(deleted).toEqual([]);
    });
});

describe('backupBinlogs', () => {
    let directory: string;
    let files: Map<string, { content: string; lastModified: Date }>;
    let logs: string[];

    beforeEach(() => {
        directory = fs.mkdtempSync(path.join(os.tmpdir(), 'binlogs-'));
        files = new Map();
        logs = [];
        vi.useFakeTimers({ now, toFake: ['Date'] });

        // Copies instead of encrypting
        const gpg = '#!/bin/sh\nwhile [ "$1" != "--output" ]; do shift; done\ncp "$3" "$2"\n';
        fs.mkdirSync(directory + '/bin');
        fs.writeFileSync(directory + '/bin/gpg', gpg, { mode: 0o755 });
        vi.stubEnv('PATH', directory + '/bin:' + process.env.PATH);
        vi.stubGlobal('STAMHOOFD', {
            environment: 'development',
            objectStoragePath: 'backups',
            localBackupFolder: directory + '/local/',
            keyFingerprint: 'key',
            SPACES_BUCKET: 'bucket',
            SPACES_ENDPOINT: 'storage.example.com',
            SPACES_KEY: 'key',
            SPACES_SECRET: 'secret',
        });
        vi.mocked(Database.select).mockImplementation(((query: string) =>
            Promise.resolve([
                query === 'SHOW BINARY LOGS'
                    ? logs.map((name) => ({ '': { Log_name: name } }))
                    : [{ session_variables: { Value: directory + '/mysql-bin' } }],
            ])) as any);
        vi.spyOn(S3Client.prototype, 'send').mockImplementation((async (command: any) => {
            const key = command.input.Key as string;
            if (command instanceof DeleteObjectCommand) {
                files.delete(key);
                return {};
            }
            if (command instanceof HeadObjectCommand) {
                if (!files.has(key)) {
                    throw Object.assign(new Error('Not found'), { name: 'NotFound' });
                }
                return {};
            }
            if (command instanceof PutObjectCommand) {
                const chunks: Buffer[] = [];
                for await (const chunk of command.input.Body as AsyncIterable<Buffer>) {
                    chunks.push(chunk);
                }
                const content = gunzipSync(Buffer.concat(chunks), {
                    maxOutputLength: 1024,
                }).toString('utf8', 8);
                files.set(key, { content, lastModified: new Date() });
                return { $metadata: { httpStatusCode: 200 } };
            }
            return {
                Contents: [...files].map(([Key, { lastModified }]) => ({
                    Key,
                    LastModified: lastModified,
                    Size: 1,
                })),
            };
        }) as any);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
        fs.rmSync(directory, { recursive: true });
    });

    /** MySQL creates a new binary log */
    function createLog(number: number, content: string, date = new Date()) {
        const name = 'mysql-bin.' + number.toString().padStart(6, '0');
        const header = Buffer.from('fe62696e00000000', 'hex');
        header.writeUInt32LE(Math.floor(date.getTime() / 1000), 4);
        fs.writeFileSync(path.join(directory, name), Buffer.concat([header, Buffer.from(content)]));
        logs.push(name);
    }

    function wait(minutes: number) {
        vi.setSystemTime(Date.now() + minutes * 60 * 1000);
    }

    function uploads() {
        return Object.fromEntries(
            [...files].map(([key, { content }]) => [path.basename(key), content]).sort(),
        );
    }

    test('uploads finished logs once and the current log as partial', async () => {
        createLog(1, 'a');
        createLog(2, 'b');
        await backupBinlogs();
        expect(uploads()).toEqual({
            'binlog.0000000001.gz.enc': 'a',
            'binlog.0000000002.partial.gz.enc': 'b',
        });

        wait(5);
        createLog(3, 'c');
        await backupBinlogs();
        expect(uploads()).toEqual({
            'binlog.0000000001.gz.enc': 'a',
            'binlog.0000000002.gz.enc': 'b',
            'binlog.0000000003.partial.gz.enc': 'c',
        });
    });

    test.each([
        { title: 'fewer logs than before', newLogs: 1 },
        { title: 'as many logs as before', newLogs: 2 },
        { title: 'more logs than before', newLogs: 3 },
    ])('keeps the old logs when MySQL restarts the numbering, with $title', async ({ newLogs }) => {
        createLog(1, 'old 1');
        createLog(2, 'old 2');
        await backupBinlogs();
        const old = uploads();

        wait(5);
        logs = [];
        for (let i = 1; i <= newLogs; i++) {
            createLog(i, 'new ' + i);
        }
        const expected = Object.fromEntries(
            logs.map((_, i) => [
                `binlog.010000000${i + 1}${i + 1 === newLogs ? '.partial' : ''}.gz.enc`,
                'new ' + (i + 1),
            ]),
        );
        await backupBinlogs();
        expect(uploads()).toEqual({ ...old, ...expected });

        // The next pass continues with the same numbers
        wait(5);
        await backupBinlogs();
        expect(uploads()).toEqual({ ...old, ...expected });
    });

    test('notices a reset when MySQL created later logs with an old date while restoring', async () => {
        createLog(1, 'old 1');
        createLog(2, 'old 2');
        await backupBinlogs();
        const old = uploads();

        wait(5);
        logs = [];
        createLog(1, 'new 1');
        createLog(2, 'new 2', daysAgo(5));
        await backupBinlogs();
        expect(uploads()).toEqual({
            ...old,
            'binlog.0100000001.gz.enc': 'new 1',
            'binlog.0100000002.partial.gz.enc': 'new 2',
        });
    });

    test('uploads the logs that were skipped after an earlier reset', async () => {
        // Before we noticed resets: 1 and 2 are from before the reset, 3 is from after it
        for (const [number, content] of [
            ['1', 'old 1'],
            ['2', 'old 2'],
            ['3.partial', 'new 3'],
        ]) {
            files.set(`${folder}binlog.000000000${number}.gz.enc`, {
                content,
                lastModified: content === 'new 3' ? now : daysAgo(10),
            });
        }
        const old = uploads();
        createLog(2, 'new 2', daysAgo(1));
        createLog(3, 'new 3', daysAgo(0.1));

        await backupBinlogs();
        expect(uploads()).toEqual({
            ...old,
            'binlog.0100000002.gz.enc': 'new 2',
            'binlog.0100000003.partial.gz.enc': 'new 3',
        });
    });

    test('continues with the same numbers after a pass that stopped halfway', async () => {
        createLog(1, 'old 1');
        createLog(2, 'old 2');
        await backupBinlogs();
        const old = uploads();

        wait(5);
        logs = [];
        createLog(1, 'new 1');
        createLog(2, 'new 2');
        logs.push('mysql-bin.000003');
        await expect(backupBinlogs()).rejects.toThrow();

        logs.pop();
        createLog(3, 'new 3');
        wait(5);
        await backupBinlogs();
        expect(uploads()).toEqual({
            ...old,
            'binlog.0100000001.gz.enc': 'new 1',
            'binlog.0100000002.gz.enc': 'new 2',
            'binlog.0100000003.partial.gz.enc': 'new 3',
        });
    });

    test('keeps every history when MySQL restarts the numbering twice', async () => {
        for (const content of ['a', 'b', 'c']) {
            logs = [];
            createLog(1, content);
            await backupBinlogs();
            wait(5);
        }
        expect(uploads()).toEqual({
            'binlog.0000000001.partial.gz.enc': 'a',
            'binlog.0100000001.partial.gz.enc': 'b',
            'binlog.0200000001.partial.gz.enc': 'c',
        });
    });

    test('continues with the same numbers when MySQL already purged the last uploaded log', async () => {
        createLog(1, 'a');
        await backupBinlogs();

        wait(60);
        logs = [];
        createLog(3, 'c');
        await backupBinlogs();
        expect(Object.keys(uploads())).toEqual([
            'binlog.0000000001.partial.gz.enc',
            'binlog.0000000003.partial.gz.enc',
        ]);
    });
});
