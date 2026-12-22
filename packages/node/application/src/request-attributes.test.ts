import { context, logs } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
    InMemoryLogRecordExporter,
    LoggerProvider,
    SimpleLogRecordProcessor,
} from '@opentelemetry/sdk-logs';
import { afterEach, beforeEach, expect, it } from 'vitest';
import {
    requestAttributes,
    requestAttributesProcessor,
    setRequestAttribute,
    withRequestAttributes,
} from './request-attributes.js';

const exporter = new InMemoryLogRecordExporter();
let provider: LoggerProvider;

beforeEach(() => {
    exporter.reset();
    provider = new LoggerProvider({
        processors: [requestAttributesProcessor, new SimpleLogRecordProcessor({ exporter })],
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

    const first = withRequestAttributes({ 'http.request.id': 1 }, async () => {
        logger.emit({ body: 'first before' });
        await firstWaits;
        setRequestAttribute('user.id', 'user-1');
        logger.emit({ body: 'first after' });
    });
    await withRequestAttributes({ 'http.request.id': 2 }, async () => {
        await Promise.resolve();
        logger.emit({ body: 'second', attributes: { 'http.request.id': 'own' } });
        expect(requestAttributes()).toEqual({ 'http.request.id': 2 });
    });
    releaseFirst();
    await first;

    setRequestAttribute('user.id', 'nobody');
    logger.emit({ body: 'outside' });
    expect(requestAttributes()).toBeUndefined();

    expect(attributes()).toEqual([
        { 'http.request.id': 1 },
        // An attribute set on the record itself wins.
        { 'http.request.id': 'own' },
        { 'http.request.id': 1, 'user.id': 'user-1' },
        {},
    ]);
});
