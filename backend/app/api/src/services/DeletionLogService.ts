import { DeleteObjectCommand, ListObjectsCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { Image } from '@stamhoofd/models';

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
export type DeletionLogEntry = { type: DeletionLogType; id: string; deletedAt: Date };

const REQUEST_CONCURRENCY = 20;

/**
 * Remembers which members, registrations, invitations, documents, emails, accounts, payments, balance items and invoices were deleted, and which members, orders and organizations were anonymized.
 *
 * The log is kept in the file storage and not in the database: when a database backup is restored,
 * the deleted data comes back, and the log is needed to delete it again.
 * It only contains ids.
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
     * Writes several entries, REQUEST_CONCURRENCY at a time: a payment group can have thousands of parts, and one
     * request after another would take most of the time of deleting it.
     */
    static async addAll(type: DeletionLogType, ids: string[]) {
        for (let i = 0; i < ids.length; i += REQUEST_CONCURRENCY) {
            await Promise.all(ids.slice(i, i + REQUEST_CONCURRENCY).map((id) => this.add(type, id)));
        }
    }

    static async removeAll(type: DeletionLogType, ids: string[]) {
        for (let i = 0; i < ids.length; i += REQUEST_CONCURRENCY) {
            await Promise.all(ids.slice(i, i + REQUEST_CONCURRENCY).map((id) => this.remove({ type, id })));
        }
    }

    static async getAll(): Promise<DeletionLogEntry[]> {
        if (!this.isAvailable) {
            return [];
        }

        const entries: DeletionLogEntry[] = [];
        for (const type of DELETION_LOG_TYPES) {
            const prefix = this.folder + type + '/';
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
                        entries.push({
                            type,
                            id: object.Key.substring(prefix.length),
                            deletedAt: object.LastModified,
                        });
                    }
                }

                if (!response.IsTruncated || !response.Contents?.length) {
                    break;
                }
                marker = response.Contents[response.Contents.length - 1].Key;
            }
        }
        return entries;
    }

    static async remove(entry: { type: DeletionLogType; id: string }) {
        if (!this.isAvailable) {
            return;
        }
        await Image.getS3Client().send(
            new DeleteObjectCommand({
                Bucket: STAMHOOFD.SPACES_BUCKET,
                Key: this.folder + entry.type + '/' + entry.id,
            }),
        );
    }
}
