import { logs } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { Formatter } from '@stamhoofd/utility';
import { createHash } from 'crypto';
import fs from 'fs/promises';
import path from 'path';

const logger = logs.getLogger('@stamhoofd/backend-renderer');

export class TTLFileCache {
    private static readonly PURGE_INTERVAL_MS = 60 * 60 * 1000;

    private cachePath: string;
    private purgeTimer: NodeJS.Timeout | undefined;

    constructor(name: string, private readonly ttl: number) {
        if (!STAMHOOFD.CACHE_PATH) {
            throw new Error('Missing STAMHOOFD.CACHE_PATH');
        }
        this.cachePath = STAMHOOFD.CACHE_PATH + '/' + Formatter.slug(name);

        // Clear on boot
        void this.clear();
    }

    keyToFilePath(key: string): string {
        // Filesystems limit a filename to 255 bytes, while a key (such as a URL) can be longer.
        // A hash always fits, and keeps the key out of the messages of filesystem errors.
        return path.join(this.cachePath, createHash('sha256').update(key).digest('hex'));
    }

    async cacheFile(key: string, contents: string): Promise<void> {
        await fs.mkdir(this.cachePath, { recursive: true });
        await fs.writeFile(this.keyToFilePath(key), contents, 'utf-8');
    }

    async checkCache(key: string, ttlMs?: number): Promise<string | null> {
        const filePath = this.keyToFilePath(key);
        try {
            if (ttlMs !== undefined) {
                const stat = await fs.stat(filePath);
                if (stat.mtimeMs < Date.now() - ttlMs) {
                    return null;
                }
            }
            return await fs.readFile(filePath, 'utf-8');
        } catch (err: unknown) {
            if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
                return null;
            }
            throw err;
        }
    }

    async clear() {
        try {
            await fs.rm(this.cachePath, { recursive: true });
        } catch (error) {
            if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return;
            void reportException({
                error,
                boundary: 'backend.renderer.cache_clear',
                logger,
                body: 'Failed to clear renderer cache',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }
    }

    /** Remove expired files every hour, so the cache doesn't keep growing until the next restart. */
    startAutoPurge(): void {
        if (this.purgeTimer) {
            return;
        }
        this.purgeTimer = setInterval(() => {
            this.purgeCache(this.ttl).catch((error: unknown) => {
                void reportException({
                    error,
                    boundary: 'backend.renderer.cache_purge',
                    logger,
                    body: 'Failed to purge renderer cache',
                });
            });
        }, TTLFileCache.PURGE_INTERVAL_MS);
        this.purgeTimer.unref();
    }

    stopAutoPurge(): void {
        clearInterval(this.purgeTimer);
        this.purgeTimer = undefined;
    }

    async purgeCache(ttlMs: number): Promise<void> {
        let entries: string[];

        try {
            entries = await fs.readdir(this.cachePath);
        } catch (err: unknown) {
            if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
                return; // Cache directory doesn't exist yet — nothing to purge
            }
            throw err;
        }

        const cutoff = Date.now() - ttlMs;

        await Promise.all(
            entries.map(async (entry) => {
                const filePath = path.join(this.cachePath, entry);
                try {
                    const stat = await fs.stat(filePath);
                    if (stat.isFile() && stat.mtimeMs < cutoff) {
                        // eslint-disable-next-line node-security/no-toctou-vulnerability -- The stat only selects expired cache entries, not access permissions; unlink does not follow symlinks and concurrent deletion is caught below.
                        await fs.unlink(filePath);
                    }
                } catch {
                    // File may have been deleted concurrently — ignore
                }
            }),
        );
    }
}
