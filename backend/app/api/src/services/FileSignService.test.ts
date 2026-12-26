import { S3Client } from '@aws-sdk/client-s3';
import { File } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';

import { FileSignService } from './FileSignService.js';

describe('FileSignService', () => {
    let originalClient: S3Client;

    beforeEach(() => {
        TestUtils.setEnvironment('SPACES_BUCKET', 'test-bucket');
        TestUtils.setEnvironment('SPACES_ENDPOINT', 'test.digitaloceanspaces.com');

        originalClient = FileSignService.s3;
        FileSignService.s3 = new S3Client({
            forcePathStyle: false,
            endpoint: 'https://test.digitaloceanspaces.com',
            credentials: {
                accessKeyId: 'test-key',
                secretAccessKey: 'test-secret',
            },
            region: 'eu-west-1',
        });
    });

    afterEach(() => {
        FileSignService.s3 = originalClient;
    });

    const buildFile = (data: { path: string; contentType?: string | null }) => {
        return new File({
            id: '1c9ab9e6-1234-4c5e-9f1a-000000000000',
            server: 'https://test-bucket.test.digitaloceanspaces.com',
            path: data.path,
            size: 100,
            isPrivate: true,
            contentType: data.contentType ?? null,
        });
    };

    const getSignedQuery = async (file: File) => {
        const signed = await FileSignService.withSignedUrl(file);
        expect(signed?.signedUrl).toBeDefined();
        return new URL(signed!.signedUrl!).searchParams;
    };

    describe('isStoredOnOwnServer', () => {
        const fileOn = (server: string) =>
            new File({
                id: '1c9ab9e6-1234-4c5e-9f1a-000000000001',
                server,
                path: 'p/abc/file.pdf',
                size: 100,
                isPrivate: false,
                contentType: 'application/pdf',
            });

        test.each([
            ['https://test-bucket.test.digitaloceanspaces.com', true],
            ['HTTPS://TEST-BUCKET.test.digitaloceanspaces.com:443', true],
            ['http://test-bucket.test.digitaloceanspaces.com', false],
            ['https://test-bucket.test.digitaloceanspaces.com.attacker.example', false],
            ['https://attacker.example/test-bucket.test.digitaloceanspaces.com', false],
            ['https://test-bucket.test.digitaloceanspaces.com@attacker.example', false],
            ['http://169.254.169.254', false],
        ])('%s -> %s', (server, expected) => {
            expect(FileSignService.isStoredOnOwnServer(fileOn(server))).toBe(expected);
        });

        test('nothing is trusted when the storage is not configured', () => {
            TestUtils.setEnvironment('SPACES_BUCKET', '');
            expect(
                FileSignService.isStoredOnOwnServer(
                    fileOn('https://test-bucket.test.digitaloceanspaces.com'),
                ),
            ).toBe(false);
        });
    });

    test('A signed url never renders a file type a browser could execute', async () => {
        const query = await getSignedQuery(
            buildFile({
                path: 'users/1/abc/report.docx',
                contentType:
                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            }),
        );

        expect(query.get('response-content-disposition')).toBe('attachment');

        // The response headers are part of what is signed, so they can't be stripped from the url
        expect(query.get('X-Amz-SignedHeaders')).toBeDefined();
        expect(query.get('X-Amz-Signature')).toBeTruthy();
    });

    test('A signed url renders file types a browser cannot execute', async () => {
        const pdf = await getSignedQuery(
            buildFile({ path: 'users/1/abc/invoice.pdf', contentType: 'application/pdf' }),
        );
        expect(pdf.get('response-content-disposition')).toBe('inline');

        const image = await getSignedQuery(
            buildFile({ path: 'users/1/abc/photo.jpg', contentType: 'image/jpeg' }),
        );
        expect(image.get('response-content-disposition')).toBe('inline');
    });

    test('It downloads files that were uploaded before we validated content types', async () => {
        // These were stored with a content type chosen by the uploader, and with an extension derived from it
        const svg = await getSignedQuery(
            buildFile({ path: 'users/1/abc/evil.svg', contentType: 'image/svg+xml' }),
        );
        expect(svg.get('response-content-disposition')).toBe('attachment');

        const html = await getSignedQuery(
            buildFile({ path: 'users/1/abc/evil', contentType: 'text/html' }),
        );
        expect(html.get('response-content-disposition')).toBe('attachment');

        // Both the extension and the content type have to be safe
        const disguised = await getSignedQuery(
            buildFile({ path: 'users/1/abc/evil.pdf', contentType: 'text/html' }),
        );
        expect(disguised.get('response-content-disposition')).toBe('attachment');
    });

    test('It uses the path when a file has no content type, like the images we generate', async () => {
        const image = await getSignedQuery(
            buildFile({ path: 'users/1/abc/def.png', contentType: null }),
        );
        expect(image.get('response-content-disposition')).toBe('inline');

        const unknown = await getSignedQuery(
            buildFile({ path: 'users/1/abc/def', contentType: null }),
        );
        expect(unknown.get('response-content-disposition')).toBe('attachment');
    });

    describe('reusing urls', () => {
        afterEach(() => {
            vi.useRealTimers();
        });

        const signAt = async (file: File, date: string) => {
            vi.useFakeTimers({ now: new Date(date), toFake: ['Date'] });
            return (await FileSignService.withSignedUrl(file))!.signedUrl!;
        };

        test('signs a file again every time, for an hour', async () => {
            const file = buildFile({ path: 'reuse/photo.png' });
            const first = await signAt(file, '2026-01-01T10:00:00Z');

            expect(await signAt(file, '2026-01-01T10:00:01Z')).not.toBe(first);
            const query = new URL(first).searchParams;
            expect([query.get('X-Amz-Date'), query.get('X-Amz-Expires')]).toEqual([
                '20260101T100000Z',
                '3600',
            ]);
            expect(query.has('response-cache-control')).toBe(false);
        });

        test('cacheLonger only gives that instance the same url for a day', async () => {
            const file = buildFile({ path: 'reuse/profile.png' });
            FileSignService.cacheLonger(file);
            const first = await signAt(file, '2026-01-01T00:00:00Z');

            expect(await signAt(file, '2026-01-01T23:59:59Z')).toBe(first);
            expect(await signAt(file, '2026-01-02T00:00:00Z')).not.toBe(first);
            const query = new URL(first).searchParams;
            expect(query.get('X-Amz-Expires')).toBe('172800');
            expect(query.get('response-cache-control')).toBe('private, max-age=172800, immutable');

            const copy = buildFile({ path: 'reuse/profile.png' });
            expect(
                new URL(await signAt(copy, '2026-01-01T00:00:00Z')).searchParams.get(
                    'X-Amz-Expires',
                ),
            ).toBe('3600');
        });
    });

    describe('verifying signatures', () => {
        const server = 'https://test-bucket.test.digitaloceanspaces.com';

        test('A signature of a file with line breaks in its name cannot be reused for another path', async () => {
            // The name can contain the remaining lines of another file
            const signed = new File({
                id: '1c9ab9e6-1234-4c5e-9f1a-000000000002',
                server,
                path: 'users/1/attacker/upload.pdf',
                size: 100,
                name: 'x\npath: users/2/victim/secret.pdf\nsize: 100\nname: secret.pdf',
                isPrivate: true,
                contentType: 'application/pdf',
            });
            expect(await signed.sign()).toBe(true);

            const forged = new File({
                id: signed.id,
                server: server + '\npath: users/1/attacker/upload.pdf\nsize: 100\nname: x',
                path: 'users/2/victim/secret.pdf',
                size: 100,
                name: 'secret.pdf',
                isPrivate: true,
                contentType: 'application/pdf',
                signature: signed.signature,
            });
            // Line breaks inside a field are not part of the payload, so every field stays on its own line
            expect(forged.signPayload).not.toBe(signed.signPayload);
            expect(signed.signPayload.split('\n')).toHaveLength(7);

            expect(await forged.verify()).toBe(false);
            expect(await forged.withSignedUrl()).toBeNull();
            expect(await signed.verify()).toBe(true);
        });

        test('A signature from before line breaks were left out cannot be reused for another path', async () => {
            const signed = new File({
                id: '1c9ab9e6-1234-4c5e-9f1a-000000000004',
                server,
                path: 'users/1/attacker/upload.pdf',
                size: 100,
                name: 'x\npath: users/2/victim/secret.pdf\nsize: 100\nname: secret.pdf',
                isPrivate: true,
            });
            // The payload as it was signed in the past
            const oldPayload = `id: ${signed.id}\nserver: ${server}\npath: ${signed.path}\nsize: 100\nname: ${signed.name}\nisPrivate: true`;
            const payload = vi.spyOn(signed, 'signPayload', 'get').mockReturnValue(oldPayload);
            expect(await signed.sign()).toBe(true);
            payload.mockRestore();

            const forged = new File({
                id: signed.id,
                server: server + '\npath: users/1/attacker/upload.pdf\nsize: 100\nname: x',
                path: 'users/2/victim/secret.pdf',
                size: 100,
                name: 'secret.pdf',
                isPrivate: true,
                signature: signed.signature,
            });

            expect(await forged.verify()).toBe(false);
            // The file itself also has to be uploaded again
            expect(await signed.verify()).toBe(false);
        });

        test('Line breaks of every kind are left out of the payload', () => {
            const file = new File({
                id: 'id',
                server,
                path: 'a\r\nb',
                size: 1,
                name: 'c\rd\ne',
                isPrivate: true,
                contentType: 'text/\r\nplain',
            });
            expect(file.signPayload).toBe(
                `id: id\nserver: ${server}\npath: ab\nsize: 1\nname: cde\nisPrivate: true\ncontentType: text/plain`,
            );
        });

        test('The payload of a file without line breaks did not change', () => {
            const file = new File({
                id: 'id',
                server,
                path: 'users/1/abc/contract.pdf',
                size: 100,
                isPrivate: true,
            });
            expect(file.signPayload).toBe(
                `id: id\nserver: ${server}\npath: users/1/abc/contract.pdf\nsize: 100\nname: null\nisPrivate: true`,
            );

            file.name = 'contract.pdf';
            file.contentType = 'application/pdf';
            expect(file.signPayload).toBe(
                `id: id\nserver: ${server}\npath: users/1/abc/contract.pdf\nsize: 100\nname: contract.pdf\nisPrivate: true\ncontentType: application/pdf`,
            );
        });

        test('A file without line breaks keeps its signature', async () => {
            const file = new File({
                id: '1c9ab9e6-1234-4c5e-9f1a-000000000003',
                server,
                path: 'users/1/abc/contract.pdf',
                size: 100,
                name: 'contract.pdf',
                isPrivate: true,
                contentType: 'application/pdf',
            });
            expect(await file.sign()).toBe(true);
            expect(await file.verify()).toBe(true);
        });
    });
});
