import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics } from '@stamhoofd/common-errors';
import { shutdownTelemetry } from './telemetry.js';
import { pathToFileURL } from 'node:url';
import type { Application } from './application.js';

/** Loads the local module chosen by the launcher, relative to the app's working directory. */
async function loadApplication(path: string): Promise<Application> {
    // The runner is a Node executable: its positional argument selects the local program to run.
    // oxlint-disable-next-line node-security/no-unsafe-dynamic-require, no-unsanitized/method
    const { default: application } = (await import(pathToFileURL(path).href)) as {
        default?: Application;
    };
    if (typeof application?.name !== 'string' || typeof application.start !== 'function') {
        throw new Error(
            `${path} must default-export an application with a name and a start function.`,
        );
    }
    return application;
}

/** Executable boundary: flush fatal records before exiting; never print a thrown payload. */
export async function runApplicationCommand(run: (application: Application) => Promise<void>) {
    if (!process.argv[2]) throw new Error('Expected a path to the application module.');
    let application: Application;
    try {
        application = await loadApplication(process.argv[2]);
    } catch (error) {
        console.error(
            'Could not load the application module. Expected a default export with name and start.',
            errorDiagnostics(error),
        );
        process.exit(1);
    }
    process.once('unhandledRejection', (error) => {
        console.error('Fatal unhandled rejection', errorDiagnostics(error));
        logs.getLogger('@stamhoofd/node-application').emit({
            eventName: 'application.unhandled',
            severityNumber: SeverityNumber.ERROR,
        });
        void shutdownTelemetry().finally(() => process.exit(1));
    });
    try {
        await run(application);
    } catch (error) {
        // runApplication has already recorded and flushed the startup failure.
        console.error('Application startup failed', errorDiagnostics(error));
        process.exit(1);
    }
}
