import { DeleteObjectCommand, ListObjectsCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { Image } from '@stamhoofd/models';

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
}
