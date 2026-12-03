import { PutObjectCommand } from '@aws-sdk/client-s3';
import { Image } from '@stamhoofd/models';
import { FileDeletionService } from './FileDeletionService.js';

export type DeletionLogType = 'member' | 'organization';
export type DeletionLogEntry = { type: DeletionLogType; id: string; deletedAt: Date };

/**
 * Remembers which members were deleted and which organizations were anonymized.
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

    private static get folder(): string {
        return FileDeletionService.rootFolder + 'deletion-log/';
    }

    static async add(type: DeletionLogType, id: string) {
        if (!FileDeletionService.isAvailable) {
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

    static async getAll(): Promise<DeletionLogEntry[]> {
        if (!FileDeletionService.isAvailable) {
            return [];
        }

        const entries: DeletionLogEntry[] = [];
        for (const type of ['member', 'organization'] as const) {
            const prefix = this.folder + type + '/';
            for (const object of await FileDeletionService.list(prefix)) {
                entries.push({
                    type,
                    id: object.key.substring(prefix.length),
                    deletedAt: object.lastModified,
                });
            }
        }
        return entries;
    }

    static async remove(entry: { type: DeletionLogType; id: string }) {
        if (!FileDeletionService.isAvailable) {
            return;
        }
        await FileDeletionService.deleteKey(this.folder + entry.type + '/' + entry.id);
    }
}
