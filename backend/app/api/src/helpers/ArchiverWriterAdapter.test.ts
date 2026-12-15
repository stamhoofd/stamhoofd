import { logs, SeverityNumber } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { setExceptionReporter } from '@stamhoofd/common-errors';
import { ArchiverWriterAdapter, XlsxWriter } from '@stamhoofd/excel-writer';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

let directory: string;
const log = vi.fn<(record: LogRecord) => void>();

beforeAll(() => {
    logs.setGlobalLoggerProvider({
        getLogger: (scope) => ({
            enabled: () => true,
            emit(record: LogRecord) {
                if (scope === '@stamhoofd/excel-writer') log(record);
            },
        }),
    });
});

afterAll(() => {
    logs.disable();
});

afterEach(async () => {
    log.mockClear();
    setExceptionReporter(undefined);
    vi.restoreAllMocks();
    if (directory) {
        await fs.rm(directory, { recursive: true, force: true });
    }
});

it.each(['close', 'abort'] as const)('reports failed cleanup on %s', async (operation) => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'excel-cleanup-'));
    vi.spyOn(os, 'tmpdir').mockReturnValue(directory);
    const report = vi.fn<(boundary: string, error: Error) => void>();
    setExceptionReporter(report);
    const output = new Writable({
        write(_chunk, _encoding, callback) {
            callback();
        },
    });
    const adapter = new ArchiverWriterAdapter(output);
    for (const name of ['sheet1.xml', 'sheet2.xml']) {
        const writer = (await adapter.addFile(name)).getWriter();
        await writer.write(Buffer.from('<sheet/>'));
        await writer.close();
        writer.releaseLock();
    }

    const [first, second] = adapter.fileStreams;
    vi.spyOn(fs, 'unlink').mockRejectedValueOnce(
        Object.assign(new Error(`Permission denied for ${first.tmpFile}`), { code: 'EACCES' }),
    );

    await adapter[operation]();
    if (operation === 'close') {
        await finished(output);
    }

    await expect(fs.stat(path.dirname(second.tmpFile))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(report).toHaveBeenCalledExactlyOnceWith(
        'backend.excel.temporary_cleanup',
        expect.objectContaining({ message: 'Failed to remove Excel temporary files' }),
    );
    expect(report.mock.calls[0][1].cause).toBeUndefined();
    expect(report.mock.calls[0][1].stack).not.toContain(first.tmpFile);
    expect(log).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            body: 'Failed to remove Excel temporary files',
            severityNumber: SeverityNumber.ERROR,
            attributes: expect.objectContaining({
                'exception.boundary': 'backend.excel.temporary_cleanup',
            }),
        }),
    );
});

it('tolerates already-missing temporary files and expected stream abort errors', async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'excel-cleanup-'));
    vi.spyOn(os, 'tmpdir').mockReturnValue(directory);
    const report = vi.fn();
    setExceptionReporter(report);
    const adapter = new ArchiverWriterAdapter(new Writable());
    const stream = await adapter.addFile('sheet.xml');
    const writer = stream.getWriter();
    await writer.write(Buffer.from('<sheet/>'));
    await writer.close();
    writer.releaseLock();
    await fs.unlink(adapter.fileStreams[0].tmpFile);
    vi.spyOn(stream, 'abort').mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'));

    await adapter.abort();
    await adapter.abort();

    expect(await fs.readdir(directory)).toEqual([]);
    expect(report).not.toHaveBeenCalled();
});

it('reports unexpected workbook abort failures and still aborts the ZIP writer', async () => {
    const report = vi.fn();
    setExceptionReporter(report);
    const abort = vi.fn().mockResolvedValue(undefined);
    const writer = new XlsxWriter({
        addFile: () => Promise.resolve(new WritableStream()),
        addDirectory: () => Promise.resolve(),
        close: () => Promise.resolve(),
        abort,
    });
    vi.spyOn(writer.styles, 'abort').mockRejectedValueOnce(new Error('Cannot close /private/file'));
    writer.sharedStrings.writeStream = new WritableStream();
    await writer.sharedStrings.writeStream.close();

    await writer.abort();

    expect(abort).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledExactlyOnceWith(
        'backend.excel.abort',
        expect.objectContaining({ message: 'Failed to abort Excel styles writer' }),
    );
});

it('finishes the ZIP before removing its private temporary directory', async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'excel-security-'));
    vi.spyOn(os, 'tmpdir').mockReturnValue(directory);
    const chunks: Buffer[] = [];
    const output = new Writable({
        write(chunk: Buffer, _encoding, callback) {
            chunks.push(chunk);
            callback();
        },
    });
    const adapter = new ArchiverWriterAdapter(output);
    const writer = (await adapter.addFile('sheet.xml')).getWriter();
    await writer.write(Buffer.from('<sheet/>'));
    await writer.close();
    writer.releaseLock();
    await adapter.close();
    await finished(output);
    expect(Buffer.concat(chunks).subarray(0, 2).toString()).toBe('PK');
    expect(await fs.readdir(directory)).toEqual([]);
});

it('keeps export data outside a pre-created shared directory and removes private temporary files on abort', async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'excel-security-'));
    vi.spyOn(os, 'tmpdir').mockReturnValue(directory);
    const hostileDirectory = path.join(directory, 'attacker-controlled');
    await fs.mkdir(hostileDirectory);
    await fs.symlink(hostileDirectory, path.join(directory, 'stamhoofd-excel-writer'));
    const adapter = new ArchiverWriterAdapter(
        new Writable({
            write(_chunk, _encoding, callback) {
                callback();
            },
        }),
    );
    const stream = await adapter.addFile('sheet.xml');
    const writer = stream.getWriter();
    const filePath = adapter.fileStreams[0].tmpFile;

    try {
        await writer.write(Buffer.from('private export data'));
        await writer.close();
        expect(await fs.readdir(hostileDirectory)).toEqual([]);
        expect(await fs.readFile(filePath, 'utf8')).toBe('private export data');
        expect((await fs.stat(path.dirname(filePath))).mode & 0o777).toBe(0o700);
        expect((await fs.stat(filePath)).mode & 0o777).toBe(0o600);
    } finally {
        writer.releaseLock();
        await adapter.abort();
    }
    await expect(fs.stat(path.dirname(filePath))).rejects.toMatchObject({ code: 'ENOENT' });
});
