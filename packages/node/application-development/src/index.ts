import { initializeTelemetry, runApplication, type Application } from '@stamhoofd/node-application';
import { terminalLogs } from '@stamhoofd/node-opentelemetry-terminal/application-logs';

export function runDevelopment<T>(application: Application<T>) {
    return runApplication(application, (name) =>
        initializeTelemetry(name, { logs: () => terminalLogs }),
    );
}
