import { logs, SeverityNumber } from '@opentelemetry/api';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'; // ES Modules import
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { DecodedRequest, Request, Response } from '@stamhoofd/node-endpoints';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import { File, supportedFileTypes } from '@stamhoofd/structures';
import * as jose from 'jose';

const logger = logs.getLogger('@stamhoofd/backend');

const secondsPerDay = 24 * 60 * 60;
const maxLongCachedUrls = 10_000;

/**
 * This service creates signed urls for valid files
 */
export class FileSignService {
    static s3: S3Client;

    /**
     * The urls of files marked with cacheLonger, by everything that changes them, oldest first. A list of members shows a
     * picture of every member: signing them all again for every request is slow.
     */
    private static longCachedUrls = new Map<string, string>();

    private static longCachedFiles = new WeakSet<File>();

    /**
     * Gives this file the same url for a day, and lets browsers keep it for that long: for small images that are shown
     * everywhere, such as profile pictures. Everyone who gets the url can open the file for up to two days, so don't use it
     * for documents. Only for this instance of the file, not for copies.
     */
    static cacheLonger(file: File) {
        this.longCachedFiles.add(file);
    }

    /**
     * Whether the file lives on our own storage server. The server of a public file is client-supplied, so the
     * server may only download a file from there when it points at our storage.
     */
    static isStoredOnOwnServer(file: { server: string }): boolean {
        if (!STAMHOOFD.SPACES_BUCKET || !STAMHOOFD.SPACES_ENDPOINT) {
            return false;
        }

        try {
            return (
                new URL(file.server).origin ===
                new URL('https://' + STAMHOOFD.SPACES_BUCKET + '.' + STAMHOOFD.SPACES_ENDPOINT)
                    .origin
            );
        } catch {
            return false;
        }
    }

    static async load() {
        this.s3 = new S3Client({
            forcePathStyle: false, // Configures to use subdomain/virtual calling format.
            endpoint: 'https://' + STAMHOOFD.SPACES_ENDPOINT,
            credentials: {
                accessKeyId: STAMHOOFD.SPACES_KEY,
                secretAccessKey: STAMHOOFD.SPACES_SECRET,
            },
            region: 'eu-west-1', // Not used, but required by the S3Client
        });

        /**
         * Note the algorithm is only used for signing. For verification the algorithm inside the public keys are used
         */
        const alg = STAMHOOFD.FILE_SIGNING_ALG || 'ES256';

        if (!STAMHOOFD.FILE_SIGNING_PUBLIC_KEY || !STAMHOOFD.FILE_SIGNING_PRIVATE_KEY) {
            if (STAMHOOFD.environment !== 'development' && STAMHOOFD.environment !== 'test') {
                throw new Error(
                    'Missing environment variables for file signing. Please make sure FILE_SIGNING_PUBLIC_KEY, FILE_SIGNING_PRIVATE_KEY and FILE_SIGNING_ALG are set.',
                );
            }

            logger.emit({
                body: 'File signing is disabled. Set FILE_SIGNING_PUBLIC_KEY, FILE_SIGNING_PRIVATE_KEY and FILE_SIGNING_ALG to enable it',
                severityNumber: SeverityNumber.WARN,
            });

            return;
        }

        const privateKey = await jose.importJWK(STAMHOOFD.FILE_SIGNING_PRIVATE_KEY!);

        // Support for multiple public keys (in case we need to rotate keys)
        const jwks = jose.createLocalJWKSet({
            keys: [STAMHOOFD.FILE_SIGNING_PUBLIC_KEY!],
        });

        File.verifyFile = async (file) => {
            if (!file.signature) {
                return false;
            }

            try {
                const { payload, protectedHeader } = await jose.compactVerify(file.signature, jwks);

                // Check if payload matches the file
                const decoded = new TextDecoder().decode(payload);
                if (decoded !== file.signPayload) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Signed file payload does not match',
                    });
                    return false;
                }

                return true;
            } catch (e) {
                if (e instanceof jose.errors.JWSSignatureVerificationFailed) {
                    return false;
                }
                const invalidSignature =
                    e instanceof jose.errors.JWSInvalid ||
                    e instanceof jose.errors.JWKSNoMatchingKey ||
                    e instanceof jose.errors.JOSEAlgNotAllowed ||
                    e instanceof jose.errors.JOSENotSupported;
                if (!invalidSignature) {
                    void reportException({
                        error: e,
                        boundary: 'backend.file.verify_signature',
                        logger,
                        body: 'Failed to verify file signature',
                        attributes: { errorType: errorDiagnostics(e).errorType },
                    });
                } else if (STAMHOOFD.environment !== 'test') {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Failed to verify file signature',
                        attributes: { errorType: errorDiagnostics(e).errorType },
                    });
                }
                return false;
            }
        };

        File.signFile = async (file) => {
            if (!STAMHOOFD.FILE_SIGNING_PRIVATE_KEY) {
                return;
            }
            const jws = await new jose.CompactSign(new TextEncoder().encode(file.signPayload))
                .setProtectedHeader({ alg })
                .sign(privateKey);

            file.signature = jws;
        };

        File.getWithSignedUrl = async (file: File) => {
            return this.withSignedUrl(file);
        };
    }

    /**
     * Files uploaded before we validated content types can have any content type, so we decide here - and not
     * from the stored object - whether a browser may render a file. Note that this only protects private
     * files: public files are served straight from the file server, without a signed url.
     */
    static getContentDisposition(file: File): 'inline' | 'attachment' {
        // The path is generated by us and always ends with the extension the file was stored with, so it says
        // more about how the file server will serve this file than the content type does. Files we generate
        // ourselves (like the images of the Image model) don't even have a content type.
        if (!supportedFileTypes.resolveUpload({ filename: file.path })?.canRenderInline) {
            return 'attachment';
        }

        // When a file also carries a content type, both have to be safe
        if (
            file.contentType &&
            !supportedFileTypes.resolveUpload({ contentType: file.contentType })?.canRenderInline
        ) {
            return 'attachment';
        }

        return 'inline';
    }

    private static async signUrl(
        file: File,
        options: { expiresIn: number; signingDate?: Date; cacheControl?: string },
    ) {
        const command = new GetObjectCommand({
            Bucket: STAMHOOFD.SPACES_BUCKET,
            Key: file.path,
            ResponseContentDisposition: this.getContentDisposition(file),
            ResponseCacheControl: options.cacheControl,
        });
        return await getSignedUrl(this.s3, command, {
            expiresIn: options.expiresIn,
            signingDate: options.signingDate,
        });
    }

    private static async getLongCachedUrl(file: File) {
        // Signed at the start of the day, so every server gives out the same url: with another url the browser downloads
        // the file again
        const signingDate = new Date();
        signingDate.setUTCHours(0, 0, 0, 0);
        const key = [
            STAMHOOFD.SPACES_BUCKET,
            this.getContentDisposition(file),
            signingDate.getTime(),
            file.path,
        ].join(' ');

        const cached = this.longCachedUrls.get(key);
        if (cached) {
            return cached;
        }

        // Also works for a day when it is given out at the end of the day
        const expiresIn = 2 * secondsPerDay;
        const url = await this.signUrl(file, {
            expiresIn,
            signingDate,
            cacheControl: `private, max-age=${expiresIn}, immutable`,
        });

        this.longCachedUrls.set(key, url);
        if (this.longCachedUrls.size > maxLongCachedUrls) {
            const [oldest] = this.longCachedUrls.keys();
            this.longCachedUrls.delete(oldest);
        }
        return url;
    }

    static async withSignedUrl(file: File) {
        if (file.signedUrl) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Warning: file already signed',
            });
        }

        try {
            const url = this.longCachedFiles.has(file)
                ? await this.getLongCachedUrl(file)
                : await this.signUrl(file, { expiresIn: 60 * 60 });

            return new File({
                ...file,
                signedUrl: url,
            });
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.file.generate_signed_url',
                logger,
                body: 'Failed to generate signed URL for file',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
            return null;
        }
    }

    /**
     * Calls found() for every file in the struct, with a function that replaces it at that place. The
     * struct is walked synchronously: awaiting every value of a large response is a lot slower.
     */
    private static findFiles(
        data: unknown,
        found: (file: File, replace: (file: File) => void) => void,
        looped = new Set<unknown>(),
    ) {
        if (typeof data !== 'object' || data === null || data instanceof File || looped.has(data)) {
            return;
        }
        looped.add(data);

        const visit = (value: unknown, replace: (file: File) => void) => {
            if (value instanceof File) {
                found(value, replace);
                return;
            }
            this.findFiles(value, found, looped);
        };

        if (Array.isArray(data)) {
            for (let i = 0; i < data.length; i++) {
                visit(data[i], (file) => (data[i] = file));
            }
            return;
        }

        if (data instanceof Map) {
            for (const [key, value] of data) {
                visit(value, (file) => data.set(key, file));
            }
            return;
        }

        const object = data as Record<string, unknown>;
        for (const key in object) {
            visit(object[key], (file) => (object[key] = file));
        }
    }

    static async fillSignedUrlsForStruct(data: any) {
        if (data instanceof File) {
            return (await data.withSignedUrl()) ?? undefined; // never return null if it fails because we'll want to use the original file in that case
        }

        const found: { file: File; replace: (file: File) => void }[] = [];
        this.findFiles(data, (file, replace) => found.push({ file, replace }));

        for (const { file, replace } of found) {
            const signed = await file.withSignedUrl();
            if (signed) {
                replace(signed);
            }
        }
    }

    static async verifyFilesInStruct(data: any) {
        const files = new Set<File>();
        if (data instanceof File) {
            files.add(data);
        }
        this.findFiles(data, (file) => files.add(file));

        for (const file of files) {
            if (!file.isPrivate) {
                continue;
            }

            // Clear all incoming signed urls
            file.signedUrl = null;

            if (!(await file.verify())) {
                // This is the first level of defence - it prevents the server from storing untrusted files
                // but in the case this check is bypassed, we still need to check the signature when creating signed urls
                throw new SimpleError({
                    code: 'invalid_signature',
                    message: 'Invalid signature for file',
                    human: $t('%B7'),
                });
            }
        }
    }

    static async handleResponse(request: Request, response: Response) {
        const r = await this.fillSignedUrlsForStruct(response.body);
        if (r !== undefined) {
            response.body = r;
        }
    }

    static async handleDecodedRequest(
        decodedRequest: DecodedRequest<unknown, unknown, unknown>,
        _endpoint,
    ) {
        await this.verifyFilesInStruct(decodedRequest.body);
    }
}
