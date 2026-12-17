import {
    DeleteObjectCommand,
    GetObjectCommand,
    ListObjectsCommand,
    PutObjectCommand,
} from '@aws-sdk/client-s3';
import { Image } from '@stamhoofd/models';
import { v4 as uuidv4 } from 'uuid';

/**
 * retention-deleted-member: deleted by data retention, which keeps the balance items, so it is deleted again in the same way.
 * anonymized-registration: a registration moved to its own anonymized member by data retention, so it is moved again.
 * retention-deleted-registration, retention-deleted-invitation, anonymized-order, retention-deleted-document, retention-deleted-email and retention-deleted-user: by data retention.
 * retention-deleted-invoice, retention-deleted-payment and retention-deleted-balance-item: the parts of a payment group deleted by data retention.
 */
const DELETION_LOG_TYPES = [
    'member',
    'retention-deleted-member',
    'anonymized-member',
    'retention-deleted-registration',
    'retention-deleted-invitation',
    'anonymized-registration',
    'anonymized-order',
    'retention-deleted-document',
    'retention-deleted-email',
    'retention-deleted-user',
    'retention-deleted-invoice',
    'retention-deleted-payment',
    'retention-deleted-balance-item',
    'organization',
] as const;
export type DeletionLogType = (typeof DELETION_LOG_TYPES)[number];
export type DeletionLogRef = { type: DeletionLogType; id: string };
export type DeletionLogEntry = DeletionLogRef & {
    deletedAt: Date;
    /**
     * The object in the file storage that holds the entry: removing it also removes the other entries of its batch.
     */
    key: string;
};

const REQUEST_CONCURRENCY = 20;

function isDeletionLogType(value: unknown): value is DeletionLogType {
    return (DELETION_LOG_TYPES as readonly unknown[]).includes(value);
}

function getRefKey(ref: DeletionLogRef) {
    return ref.type + '/' + ref.id;
}

async function forEachConcurrently<T>(list: T[], run: (value: T) => Promise<void>) {
    for (let i = 0; i < list.length; i += REQUEST_CONCURRENCY) {
        await Promise.all(list.slice(i, i + REQUEST_CONCURRENCY).map(run));
    }
}

/**
 * Entries of the deletion log that are stored together in one file. Data retention deletes many objects at once,
 * and one request per object would take most of the time of deleting them.
 */
export class DeletionLogBatch {
    private refs: Map<string, DeletionLogRef>;

    constructor(
        /**
         * Null when the file storage is not available: nothing is written.
         */
        private readonly key: string | null,
        refs: DeletionLogRef[],
    ) {
        this.refs = new Map(refs.map((ref) => [getRefKey(ref), ref]));
    }

    has(ref: DeletionLogRef) {
        return this.refs.has(getRefKey(ref));
    }

    /**
     * For objects that were not deleted or anonymized after all: otherwise the replay of the log would do it the next
     * night. Writes the file again without them, or deletes it when nothing is left.
     */
    async remove(refs: DeletionLogRef[]) {
        let changed = false;
        for (const ref of refs) {
            changed = this.refs.delete(getRefKey(ref)) || changed;
        }
        if (!changed || !this.key) {
            return;
        }
        if (this.refs.size === 0) {
            await DeletionLogService.deleteObject(this.key);
            return;
        }
        await DeletionLogService.writeBatch(this.key, [...this.refs.values()]);
    }
}

/**
 * Remembers which members, registrations, invitations, documents, emails, accounts, payments, balance items and invoices were deleted, and which members, orders and organizations were anonymized.
 *
 * The log is kept in the file storage and not in the database: when a database backup is restored,
 * the deleted data comes back, and the log is needed to delete it again.
 * It only contains ids.
 *
 * Deleted members and anonymized organizations have an object per entry. Data retention writes its entries in batches
 * (DeletionLogBatch), with a file per batch.
 *
 * To restore a deleted member on purpose, call remove for it first: otherwise the member is deleted
 * again the next night.
 */
export class DeletionLogService {
    /**
     * Backups are kept for 90 days, so older entries can never come back.
     */
    static readonly keepDays = 100;

    private static get isAvailable(): boolean {
        return !!(
            STAMHOOFD.SPACES_BUCKET &&
            STAMHOOFD.SPACES_ENDPOINT &&
            STAMHOOFD.SPACES_KEY &&
            STAMHOOFD.SPACES_SECRET
        );
    }

    /**
     * Outside production the log has a folder per environment, like the uploads: an environment that
     * shares the storage with production never reads or changes the log of production.
     */
    private static get folder(): string {
        let root = STAMHOOFD.SPACES_PREFIX ? STAMHOOFD.SPACES_PREFIX + '/' : '';

        if (
            STAMHOOFD.environment !== 'production' &&
            STAMHOOFD.environment !== (STAMHOOFD.SPACES_PREFIX ?? '')
        ) {
            root += STAMHOOFD.environment + '/';
        }

        return root + 'deletion-log/';
    }

    private static get batchFolder(): string {
        return this.folder + 'batches/';
    }

    static async add(type: DeletionLogType, id: string) {
        if (!this.isAvailable) {
            return;
        }

        await Image.getS3Client().send(
            new PutObjectCommand({
                Bucket: STAMHOOFD.SPACES_BUCKET,
                Key: this.folder + type + '/' + id,
                Body: '',
                ACL: 'private',
            }),
        );
    }

    /**
     * Writes the entries in one file, before the objects are deleted or anonymized.
     */
    static async addBatch(refs: DeletionLogRef[]): Promise<DeletionLogBatch> {
        if (!this.isAvailable || refs.length === 0) {
            return new DeletionLogBatch(null, refs);
        }
        const key = this.batchFolder + new Date().toISOString() + '-' + uuidv4() + '.json';
        await this.writeBatch(key, refs);
        return new DeletionLogBatch(key, refs);
    }

    /**
     * The batch of the caller, which must hold the entries, or else a new batch with only these entries.
     */
    static async addToBatch(
        refs: DeletionLogRef[],
        batch?: DeletionLogBatch,
    ): Promise<DeletionLogBatch> {
        if (!batch) {
            return await this.addBatch(refs);
        }
        const missing = refs.find((ref) => !batch.has(ref));
        if (missing) {
            throw new Error('The deletion log batch does not hold ' + getRefKey(missing));
        }
        return batch;
    }

    static async writeBatch(key: string, refs: DeletionLogRef[]) {
        await Image.getS3Client().send(
            new PutObjectCommand({
                Bucket: STAMHOOFD.SPACES_BUCKET,
                Key: key,
                Body: JSON.stringify({ entries: refs.map(({ type, id }) => ({ type, id })) }),
                ContentType: 'application/json',
                ACL: 'private',
            }),
        );
    }

    static async deleteObject(key: string) {
        await Image.getS3Client().send(
            new DeleteObjectCommand({
                Bucket: STAMHOOFD.SPACES_BUCKET,
                Key: key,
            }),
        );
    }

    static async getAll(): Promise<DeletionLogEntry[]> {
        if (!this.isAvailable) {
            return [];
        }

        const entries: DeletionLogEntry[] = [];
        for (const type of DELETION_LOG_TYPES) {
            const prefix = this.folder + type + '/';
            for (const object of await this.list(prefix)) {
                entries.push({
                    type,
                    id: object.key.substring(prefix.length),
                    deletedAt: object.lastModified,
                    key: object.key,
                });
            }
        }

        await forEachConcurrently(await this.list(this.batchFolder), async (object) => {
            for (const ref of await this.readBatch(object.key)) {
                entries.push({ ...ref, deletedAt: object.lastModified, key: object.key });
            }
        });
        return entries;
    }

    private static async list(prefix: string): Promise<{ key: string; lastModified: Date }[]> {
        const objects: { key: string; lastModified: Date }[] = [];
        let marker: string | undefined = undefined;

        while (true) {
            const response = await Image.getS3Client().send(
                new ListObjectsCommand({
                    Bucket: STAMHOOFD.SPACES_BUCKET,
                    Prefix: prefix,
                    MaxKeys: 1000,
                    Marker: marker,
                }),
            );

            for (const object of response.Contents ?? []) {
                if (object.Key && object.LastModified) {
                    objects.push({ key: object.Key, lastModified: object.LastModified });
                }
            }

            if (!response.IsTruncated || !response.Contents?.length) {
                return objects;
            }
            marker = response.Contents[response.Contents.length - 1].Key;
        }
    }

    private static async readBatch(key: string): Promise<DeletionLogRef[]> {
        const response = await Image.getS3Client().send(
            new GetObjectCommand({
                Bucket: STAMHOOFD.SPACES_BUCKET,
                Key: key,
            }),
        );
        const body = JSON.parse((await response.Body?.transformToString()) ?? '{}') as {
            entries?: unknown;
        };
        if (!Array.isArray(body.entries)) {
            return [];
        }
        return body.entries.flatMap((entry: unknown) => {
            if (
                typeof entry === 'object' &&
                entry !== null &&
                'type' in entry &&
                'id' in entry &&
                isDeletionLogType(entry.type) &&
                typeof entry.id === 'string'
            ) {
                return [{ type: entry.type, id: entry.id }];
            }
            return [];
        });
    }

    static async remove(entry: { type: DeletionLogType; id: string }) {
        if (!this.isAvailable) {
            return;
        }
        await this.deleteObject(this.folder + entry.type + '/' + entry.id);
    }

    /**
     * Removes these entries, and the other entries of their batches.
     */
    static async removeEntries(entries: DeletionLogEntry[]) {
        if (!this.isAvailable) {
            return;
        }
        await forEachConcurrently([...new Set(entries.map((entry) => entry.key))], (key) =>
            this.deleteObject(key),
        );
    }
}
