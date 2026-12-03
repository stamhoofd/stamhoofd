import { DeleteObjectCommand, ListObjectsCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { Image } from '@stamhoofd/models';
import { File } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

/**
 * Replaces the file storage with an in-memory one.
 */
export class FileStorageMocker {
    /**
     * Stored keys with the date they were last changed
     */
    objects = new Map<string, Date>();

    start() {
        this.objects = new Map();
        Image.s3Client = {
            send: (command: unknown) => {
                if (command instanceof PutObjectCommand) {
                    this.objects.set(command.input.Key!, new Date());
                    return Promise.resolve({});
                }
                if (command instanceof DeleteObjectCommand) {
                    this.objects.delete(command.input.Key!);
                    return Promise.resolve({});
                }
                if (command instanceof ListObjectsCommand) {
                    return Promise.resolve({
                        Contents: [...this.objects.entries()]
                            .filter(([key]) => key.startsWith(command.input.Prefix ?? ''))
                            .map(([Key, LastModified]) => ({ Key, LastModified })),
                        IsTruncated: false,
                    });
                }
                throw new Error('Unsupported command in FileStorageMocker');
            },
        } as any;
    }

    stop() {
        Image.s3Client = null;
    }

    /**
     * Stores a file and returns the structure that refers to it.
     */
    addFile(path: string, options: { isPrivate?: boolean } = {}): File {
        this.objects.set(path, new Date());

        return new File({
            id: uuidv4(),
            server: 'https://' + STAMHOOFD.SPACES_BUCKET + '.' + STAMHOOFD.SPACES_ENDPOINT,
            path,
            size: 100,
            isPrivate: options.isPrivate ?? true,
        });
    }

    has(path: string) {
        return this.objects.has(path);
    }
}
