import type { ListObjectsCommand } from '@aws-sdk/client-s3';
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { cleanBinaryLogBackups } from './backup.js';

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
