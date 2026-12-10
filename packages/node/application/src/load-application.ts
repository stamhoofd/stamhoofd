import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException, errorDiagnostics } from '@stamhoofd/common-errors';
import { shutdownTelemetry } from './telemetry.js';
import { writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Application } from './application.js';

const logger = logs.getLogger('@stamhoofd/node-application');

async function reportFatal(
    boundary: 'backend.startup' | 'backend.rejection' | 'backend.uncaught',
    error: unknown,
) {
    const delivery = reportException(boundary, error);
    if (!delivery) return;
    let timeout: NodeJS.Timeout | undefined;
    try {
        await Promise.race([
            delivery,
            new Promise<void>((resolve) => {
                timeout = setTimeout(resolve, 1500);
            }),
        ]);
    } finally {
        clearTimeout(timeout);
    }
}

function writeFatalDiagnostic(message: string, error: unknown) {
    try {
        writeSync(process.stderr.fd, `${message} ${JSON.stringify(errorDiagnostics(error))}\n`);
    } catch {
        // A closed diagnostic stream must not prevent telemetry from flushing.
    }
}

async function flushUnhandledLog(origin: 'uncaughtException' | 'unhandledRejection') {
    try {
        logger.emit({
            eventName: 'application.unhandled',
            severityNumber: SeverityNumber.FATAL,
            attributes: { origin },
        });
    } finally {
        await shutdownTelemetry();
    }
}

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

    let handlingFatal = false;
    const handleUnhandled = (
        error: unknown,
        origin: 'uncaughtException' | 'unhandledRejection',
    ) => {
        // Strict rejection mode may emit both process events for the same failure.
        if (handlingFatal) return;
        handlingFatal = true;
        process.exitCode = 1;
        const rejection = origin === 'unhandledRejection';
        writeFatalDiagnostic(
            rejection ? 'Fatal unhandled rejection' : 'Fatal uncaught exception',
            error,
        );
        void Promise.allSettled([
            reportFatal(rejection ? 'backend.rejection' : 'backend.uncaught', error),
            flushUnhandledLog(origin),
        ]).finally(() => process.exit(1));
    };
    process.on('uncaughtException', handleUnhandled);
    process.on('unhandledRejection', (error) => handleUnhandled(error, 'unhandledRejection'));

    let loaded = false;
    try {
        const application = await loadApplication(process.argv[2]);
        loaded = true;
        await run(application);
    } catch (error) {
        if (handlingFatal) return;
        handlingFatal = true;
        // After loading, runApplication has already recorded and flushed the startup failure.
        writeFatalDiagnostic(
            loaded
                ? 'Application startup failed'
                : 'Could not load the application module. Expected a default export with name and start.',
            error,
        );
        await reportFatal('backend.startup', error);
        process.exit(1);
    }
}
