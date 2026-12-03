import { DeleteObjectCommand, ListObjectsCommand } from '@aws-sdk/client-s3';
import { Image } from '@stamhoofd/models';
import { File } from '@stamhoofd/structures';
import { FileSignService } from './FileSignService.js';

type StoredObject = { key: string; lastModified: Date };

/**
 * Deletes uploaded files from the file storage.
 */
export class FileDeletionService {
    static get isAvailable(): boolean {
        return !!(
            STAMHOOFD.SPACES_BUCKET &&
            STAMHOOFD.SPACES_ENDPOINT &&
            STAMHOOFD.SPACES_KEY &&
            STAMHOOFD.SPACES_SECRET
        );
    }

    /**
     * The folder private uploads of this environment end up in.
     *
     * Outside production this is a folder of its own, so an environment that runs on a copy of the
     * production database can never delete the files of production.
     */
    static get rootFolder(): string {
        let root = STAMHOOFD.SPACES_PREFIX ? STAMHOOFD.SPACES_PREFIX + '/' : '';

        if (
            STAMHOOFD.environment !== 'production' &&
            STAMHOOFD.environment !== (STAMHOOFD.SPACES_PREFIX ?? '')
        ) {
            root += STAMHOOFD.environment + '/';
        }

        return root;
    }

    /**
     * Returns the private files in a structure (e.g. the details of a member).
     *
     * Public files are skipped: their location is client-supplied, so it could point at a file of
     * someone else. A private file is only stored when it was signed by us.
     */
    static findPrivateFiles(data: unknown, looped = new Set<unknown>()): File[] {
        if (typeof data !== 'object' || data === null || looped.has(data)) {
            return [];
        }
        looped.add(data);

        if (data instanceof File) {
            return data.isPrivate ? [data] : [];
        }

        if (data instanceof Date) {
            return [];
        }

        const values =
            Array.isArray(data) || data instanceof Set
                ? [...data]
                : data instanceof Map
                  ? [...data.values()]
                  : Object.values(data);

        return values.flatMap((value) => this.findPrivateFiles(value, looped));
    }

    static async deleteFiles(files: File[]) {
        if (!this.isAvailable) {
            return;
        }

        for (const file of files) {
            if (
                !FileSignService.isStoredOnOwnServer(file) ||
                !file.path.startsWith(this.rootFolder)
            ) {
                continue;
            }
            await this.deleteKey(file.path);
        }
    }

    /**
     * Deletes everything in a folder, e.g. `users/<id>` for the private uploads of a user.
     */
    static async deleteFolder(folder: string) {
        if (!this.isAvailable) {
            return;
        }

        for (const object of await this.list(this.rootFolder + folder + '/')) {
            await this.deleteKey(object.key);
        }
    }

    static async deleteKey(key: string) {
        await Image.getS3Client().send(
            new DeleteObjectCommand({
                Bucket: STAMHOOFD.SPACES_BUCKET,
                Key: key,
            }),
        );
    }

    static async list(prefix: string): Promise<StoredObject[]> {
        const objects: StoredObject[] = [];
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
                break;
            }
            marker = response.Contents[response.Contents.length - 1].Key;
        }

        return objects;
    }
}
