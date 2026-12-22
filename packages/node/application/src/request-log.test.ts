import { context, logs } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
    InMemoryLogRecordExporter,
    LoggerProvider,
    SimpleLogRecordProcessor,
} from '@opentelemetry/sdk-logs';
import { afterEach, beforeEach, expect, it } from 'vitest';
import {
    requestLogAttributes,
    requestLogProcessor,
    setRequestLogAttribute,
    withRequestLogAttributes,
} from './request-log.js';

const exporter = new InMemoryLogRecordExporter();
let provider: LoggerProvider;

beforeEach(() => {
    exporter.reset();
    provider = new LoggerProvider({
        processors: [requestLogProcessor, new SimpleLogRecordProcessor({ exporter })],
    });
    logs.setGlobalLoggerProvider(provider);
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
});

afterEach(async () => {
    await provider.shutdown();
    logs.disable();
    context.disable();
});

function attributes() {
    return exporter.getFinishedLogRecords().map((record) => record.attributes);
}

it('copies request attributes to every log of that request only', async () => {
    const logger = logs.getLogger('test');
    let releaseFirst!: () => void;
    const firstWaits = new Promise<void>((resolve) => {
        releaseFirst = resolve;
    });

    const first = withRequestLogAttributes({ 'http.request.id': 1 }, async () => {
        logger.emit({ body: 'first before' });
        await firstWaits;
        setRequestLogAttribute('user.id', 'user-1');
        logger.emit({ body: 'first after' });
    });
    await withRequestLogAttributes({ 'http.request.id': 2 }, async () => {
        await Promise.resolve();
        logger.emit({ body: 'second', attributes: { 'http.request.id': 'own' } });
        expect(requestLogAttributes()).toEqual({ 'http.request.id': 2 });
    });
    releaseFirst();
    await first;

    setRequestLogAttribute('user.id', 'nobody');
    logger.emit({ body: 'outside' });
    expect(requestLogAttributes()).toBeUndefined();

    expect(attributes()).toEqual([
        { 'http.request.id': 1 },
        // An attribute set on the record itself wins.
        { 'http.request.id': 'own' },
        { 'http.request.id': 1, 'user.id': 'user-1' },
        {},
    ]);
});
