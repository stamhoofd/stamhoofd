import { initializeTelemetry, runApplication } from '@stamhoofd/node-application';
import type { Application } from '@stamhoofd/node-application';
import { terminalLogs } from '@stamhoofd/node-opentelemetry-terminal/application-logs';
import { localTraces } from './local-traces.js';

export function runDevelopment<T>(application: Application<T>) {
    return runApplication(application, (name) =>
        initializeTelemetry(name, { logs: [() => terminalLogs], traces: () => localTraces(name) }),
    );
}
