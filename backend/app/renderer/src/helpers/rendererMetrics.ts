import type { Counter, Histogram } from '@opentelemetry/api';
import { durationOptions, onApplicationMeter } from '@stamhoofd/node-application/metrics';

/** Bounded operation label shared by queue waits, page counts and retries. */
export type RenderOperation = 'pdf' | 'prerender';
/** One failed render can affect several stages of the Chromium lifecycle. */
type LifecycleStage = 'launch' | 'disconnect' | 'browser_close' | 'page_open' | 'page_close';
/** Lookup and write results are counted separately for the same request. */
type CacheOutcome = 'hit' | 'miss' | 'invalid' | 'read_error' | 'stored' | 'write_error';

let queueWait: Histogram | undefined;
let lifecycleFailures: Counter | undefined;
let retries: Counter | undefined;
let cacheOutcomes: Counter | undefined;
const activePages: Record<RenderOperation, number> = { pdf: 0, prerender: 0 };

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

/** Reports renderer activity independently of trace sampling and without request data. */
export const rendererMetrics = {
    /** Record milliseconds from enqueue to dispatch, excluding browser acquisition. */
    recordQueueWait(operation: RenderOperation, elapsedMs: number): void {
        queueWait?.record(elapsedMs, { operation });
    },
    /** Count owned pages from successful open until the close attempt settles. */
    changeActivePages(operation: RenderOperation, change: 1 | -1): void {
        activePages[operation] += change;
    },
    /** Count a failed browser or page operation, including unexpected disconnects. */
    recordLifecycleFailure(stage: LifecycleStage): void {
        lifecycleFailures?.add(1, { stage });
    },
    /** Count a retry when requested, even if a cache hit avoids another render. */
    recordRetry(operation: RenderOperation): void {
        retries?.add(1, { operation });
    },
    /** Record one prerender cache lookup or write result without the URL. */
    recordCacheOutcome(outcome: CacheOutcome): void {
        cacheOutcomes?.add(1, { outcome });
    },
};
