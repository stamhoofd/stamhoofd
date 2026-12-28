import type { Page } from '@playwright/test';
import { FileSignService } from '@stamhoofd/backend/services/FileSignService';
import { Image } from '@stamhoofd/models';
import { File } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { generateKeyPairSync } from 'node:crypto';

/**
 * Keeps uploaded files in memory instead of in the file storage, and serves them to the page. Call start in beforeAll, route in
 * beforeEach and stop in afterAll.
 */
export class FakeFileStorage {
    /** By their key in the file storage */
    private files = new Map<string, Buffer>();
    private original = { signFile: File.signFile, verifyFile: File.verifyFile, getWithSignedUrl: File.getWithSignedUrl };

    async start() {
        const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
        const jwk = (key: typeof publicKey) => ({ ...key.export({ format: 'jwk' }), alg: 'ES256', kid: 'test' }) as typeof STAMHOOFD.FILE_SIGNING_PUBLIC_KEY;
        TestUtils.setPermanentEnvironment('FILE_SIGNING_ALG', 'ES256');
        TestUtils.setPermanentEnvironment('FILE_SIGNING_PUBLIC_KEY', jwk(publicKey));
        TestUtils.setPermanentEnvironment('FILE_SIGNING_PRIVATE_KEY', jwk(privateKey));
        TestUtils.setPermanentEnvironment('SPACES_BUCKET', 'test-bucket');
        TestUtils.setPermanentEnvironment('SPACES_ENDPOINT', 'files.example.com');
        TestUtils.setPermanentEnvironment('SPACES_KEY', 'test');
        TestUtils.setPermanentEnvironment('SPACES_SECRET', 'test');
        await FileSignService.load();

        Image.s3Client = {
            send: (command: { constructor: { name: string }; input: { Key: string; Body?: Buffer } }) => {
                if (command.input.Body) {
                    this.files.set(command.input.Key, Buffer.from(command.input.Body));
                }
                if (command.constructor.name === 'DeleteObjectCommand') {
                    this.files.delete(command.input.Key);
                }
                const file = this.files.get(command.input.Key);
                return Promise.resolve(file ? { Body: { transformToByteArray: () => Promise.resolve(new Uint8Array(file)) } } : {});
            },
        } as any;
    }

    /** Private files only open with a signed url */
    async route(page: Page) {
        await page.route('https://test-bucket.files.example.com/**', async (route) => {
            const url = new URL(route.request().url());
            const key = decodeURIComponent(url.pathname).slice(1);
            const file = this.files.get(key);
            await (file && (url.searchParams.has('X-Amz-Signature') || /(?:^|\/)p\//.test(key))
                ? route.fulfill({ contentType: 'image/jpeg', headers: { 'access-control-allow-origin': '*' }, body: file })
                : route.fulfill({ status: 403 }));
        });
    }

    /** The files with this text in their key. */
    find(key: string) {
        return [...this.files.entries()].filter(([k]) => k.includes(key)).map(([, file]) => file);
    }

    stop() {
        Image.s3Client = null;
        Object.assign(File, this.original);
    }
}
