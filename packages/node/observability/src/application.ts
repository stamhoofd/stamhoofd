import { runApplication as run } from '@stamhoofd/node-application';
import type { ApplicationLifecycle } from '@stamhoofd/node-application';
import { initializeTelemetry } from './telemetry.js';

export function runApplication<T>(
    service: string,
    initialize: (lifecycle: ApplicationLifecycle) => Promise<T>,
) {
    return run({ name: service, start: initialize }, initializeTelemetry);
}
