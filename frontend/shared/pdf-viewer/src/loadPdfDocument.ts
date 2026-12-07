import type { PDFDocumentProxy } from 'pdfjs-dist';
import { getDocument, PDFWorker } from 'pdfjs-dist';
// Bundled as a worker rather than referenced by url: pdf.js ships its worker as a .mjs file, and a
// static host that serves that extension as application/octet-stream makes the browser refuse the
// module script. The bundler emits a .js chunk instead, so the viewer does not depend on the
// server's mime types.
import PdfJsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker';
import jbig2WasmUrl from 'pdfjs-dist/wasm/jbig2.wasm?url';
import openJpegWasmUrl from 'pdfjs-dist/wasm/openjpeg.wasm?url';

/**
 * pdf.js decodes fax (CCITT), JBIG2 and JPEG 2000 images with wasm files it fetches by name from a
 * `wasmUrl` folder, and leaves the image out when it cannot get them. The bundler gives every file a
 * hashed name, so there is no such folder: the worker asks for a file here instead.
 */
const wasmUrls = new Map([
    ['jbig2.wasm', jbig2WasmUrl],
    ['openjpeg.wasm', openJpegWasmUrl],
]);

class BundledBinaryDataFactory {
    async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
        const url = kind === 'wasmUrl' ? wasmUrls.get(filename) : undefined;
        if (!url) {
            throw new Error(`No bundled ${kind} file ${filename}`);
        }

        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Unable to load ${filename}: ${response.status}`);
        }
        return new Uint8Array(await response.arrayBuffer());
    }
}

export interface LoadedPdf {
    document: PDFDocumentProxy;

    /** Closes the document and terminates the worker thread it runs on. */
    destroy(): Promise<void>;
}

export async function loadPdfDocument(data: Uint8Array): Promise<LoadedPdf> {
    // Handing over a port keeps this off GlobalWorkerOptions.workerSrc on purpose. A port routes
    // through pdf.js's #initializeFromPort, which never consults the global config and never
    // reaches the globalThis.pdfjsWorker check that sends a consumer to the main thread - a global
    // that @stamhoofd/pdf-parse sets while importing the same worker module elsewhere in this
    // bundle. Setting workerSrc here reads as the tidier way to do it and would bring back a
    // silent fallback to pdf.js's fake worker, where nothing renders and nothing throws.
    //
    // A worker passed in belongs to the caller: a port-initialized PDFWorker never records the
    // thread, so neither its destroy() nor the loading task's terminates it. Without the
    // terminate() calls below every load leaves an idle worker thread behind.
    const thread: Worker = new PdfJsWorker();
    const worker = PDFWorker.create({ port: thread });

    // pdf.js transfers the buffer it receives to its worker, which leaves the caller holding an
    // empty array. The app still needs its own bytes (to download or upload the same pdf), so the
    // viewer hands over a copy.
    const task = getDocument({ data: new Uint8Array(data), worker, BinaryDataFactory: BundledBinaryDataFactory });

    try {
        const document = await task.promise;

        return {
            document,
            async destroy() {
                await task.destroy();
                worker.destroy();
                thread.terminate();
            },
        };
    } catch (error) {
        worker.destroy();
        thread.terminate();
        throw error;
    }
}
