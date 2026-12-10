import type { Counter, Histogram } from '@opentelemetry/api';
import { durationOptions, onApplicationMeter } from '@stamhoofd/node-application/metrics';

export type RenderOperation = 'pdf' | 'prerender';
type LifecycleStage = 'launch' | 'disconnect' | 'browser_close' | 'page_open' | 'page_close';
type CacheOutcome = 'hit' | 'miss' | 'invalid' | 'read_error' | 'stored' | 'write_error';

let queueWait: Histogram | undefined;
let lifecycleFailures: Counter | undefined;
let retries: Counter | undefined;
let cacheOutcomes: Counter | undefined;
const activePages = { pdf: 0, prerender: 0 };

onApplicationMeter((meter) => {
    queueWait = meter?.createHistogram('stamhoofd.renderer.queue.wait', durationOptions);
    lifecycleFailures = meter?.createCounter('stamhoofd.renderer.browser.failures');
    retries = meter?.createCounter('stamhoofd.renderer.retries');
    cacheOutcomes = meter?.createCounter('stamhoofd.renderer.prerender.cache.outcomes');
    meter?.createObservableGauge('stamhoofd.renderer.pages.active').addCallback((result) => {
        result.observe(activePages.pdf, { operation: 'pdf' });
        result.observe(activePages.prerender, { operation: 'prerender' });
    });
});

export const rendererMetrics = {
    recordQueueWait(operation: RenderOperation, elapsedMs: number) {
        queueWait?.record(elapsedMs, { operation });
    },
    changeActivePages(operation: RenderOperation, change: 1 | -1) {
        activePages[operation] += change;
    },
    recordLifecycleFailure(stage: LifecycleStage) {
        lifecycleFailures?.add(1, { stage });
    },
    recordRetry(operation: RenderOperation) {
        retries?.add(1, { operation });
    },
    recordCacheOutcome(outcome: CacheOutcome) {
        cacheOutcomes?.add(1, { outcome });
    },
};
