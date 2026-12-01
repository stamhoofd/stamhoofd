import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { Image } from '@stamhoofd/models';
import { File } from '@stamhoofd/structures';

import { FileSignService } from './FileSignService.js';

/**
 * Deletes uploaded files from our storage. Until data retention, nothing ever removed them.
 */
export class FileStorageService {
    /**
     * Every file in a structure, such as the record answers of a member. An image has a file for its source and
     * one for each resolution: all of them are returned. Each file only once, by its path.
     */
    static collectFiles(data: unknown): File[] {
        const files = new Map<string, File>();
        const looped = new Set<unknown>();

        const walk = (value: unknown) => {
            if (value === null || typeof value !== 'object' || looped.has(value)) {
                return;
            }
            looped.add(value);

            if (value instanceof File) {
                files.set(value.path, value);
                return;
            }
            if (Array.isArray(value)) {
                value.forEach(walk);
                return;
            }
            if (value instanceof Map) {
                for (const item of value.values()) {
                    walk(item);
                }
                return;
            }
            for (const key of Object.keys(value)) {
                walk((value as Record<string, unknown>)[key]);
            }
        };

        walk(data);
        return [...files.values()];
    }

    /**
     * Only files on our own storage can be deleted. Throws when the storage refuses, so the caller can try again later
     * instead of losing the reference to a file that still exists.
     */
    static async deleteFile(file: File): Promise<void> {
        if (!FileSignService.isStoredOnOwnServer(file)) {
            return;
        }
        await Image.getS3Client().send(
            new DeleteObjectCommand({ Bucket: STAMHOOFD.SPACES_BUCKET, Key: file.path }),
        );
    }
}
