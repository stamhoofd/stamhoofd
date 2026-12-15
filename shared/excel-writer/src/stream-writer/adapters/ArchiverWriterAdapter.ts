import type { ZipWriterAdapter } from '../interfaces.js';
import { Writable } from 'node:stream';
import os from 'os';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import fs from 'node:fs';
import archiver from 'archiver';
import { abortExcelWriter, reportExcelCleanupFailure } from '../cleanup.js';

function isMissingFile(error: unknown): boolean {
    return error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT';
}

export class ArchiverWriterAdapter implements ZipWriterAdapter {
    output: Writable;
    fileStreams: { tmpFile: string; fileName: string; stream: WritableStream<Buffer> }[] = [];

    constructor(output: Writable) {
        this.output = output;

        // setup
        // todo
    }

    async addFile(name: string): Promise<WritableStream<Buffer>> {
        // mkdtemp creates an owned, mode-0700 directory instead of trusting a shared path.
        const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'stamhoofd-excel-writer-'));

        // generate random filename
        const tmpFilename = 'excel_writer_' + uuidv4();
        const filePath = tmpDir + '/' + tmpFilename;

        const s = fs.createWriteStream(filePath, { encoding: 'binary', flags: 'wx', mode: 0o600 });

        s.on('close', () => {
            console.log('PassThrough closed file: File written to disk', filePath);
        });

        const webStream = Writable.toWeb(s) as WritableStream<Buffer>;

        this.fileStreams.push({ tmpFile: filePath, fileName: name, stream: webStream });

        return Promise.resolve(webStream);
    }

    async addDirectory(name: string): Promise<void> {
        // Empty directories are not supported by archiver
        // Directories should be created automatically when using addFile in this adapter
    }

    async ready() {
        return Promise.resolve();
    }

    /**
     * Note: make sure all writeable streams are closed before calling this
     */
    async close() {
        // All streams should be closed now

        const archive = archiver('zip', {
            zlib: { level: 9 }, // Sets the compression level.
            highWaterMark: 1,
        });

        // good practice to catch warnings (ie stat failures and other non-blocking errors)
        archive.on('warning', function (err) {
            if (err.code === 'ENOENT') {
                console.warn(err);
            } else {
                console.error(err);
                throw err;
            }
        });

        // good practice to catch this error explicitly
        archive.on('error', function (err) {
            console.error('Archiver error', err);
            throw err;
        });

        // pipe archive data to the file
        archive.pipe(this.output);

        // Pass to destionation stream
        for (const { tmpFile, fileName } of this.fileStreams) {
            console.log('File written to disk', tmpFile);

            // Create read stream
            archive.append(fs.createReadStream(tmpFile), { name: fileName });
        }

        await archive.finalize();
        await this.removeTemporaryFiles();
    }

    async abort() {
        for (const { stream } of this.fileStreams) {
            await abortExcelWriter(stream, 'Failed to abort Excel temporary file stream');
        }

        await this.removeTemporaryFiles();
    }

    private async removeTemporaryFiles() {
        for (const { tmpFile } of this.fileStreams) {
            try {
                await fs.promises.unlink(tmpFile).catch((error: unknown) => {
                    if (!isMissingFile(error)) throw error;
                });
                await fs.promises.rmdir(path.dirname(tmpFile));
            } catch (error) {
                if (!isMissingFile(error)) {
                    reportExcelCleanupFailure(
                        'backend.excel.temporary_cleanup',
                        'Failed to remove Excel temporary files',
                    );
                }
            }
        }
    }
}
