import { ApplicationLifecycle } from './lifecycle.js';
import { initializeTelemetry } from './telemetry.js';

export interface Application<T = void> {
    name: string;
    start(lifecycle: ApplicationLifecycle): Promise<T>;
}

/**
 * Executable bootstrap boundary. Owns SDK initialization and startup-failure flush;
 * the application calls lifecycle.ready after initialization and lifecycle.close
 * after graceful cleanup. Does not install signal handlers or exit the process.
 */
export async function runApplication<T>(
    application: Application<T>,
    startTelemetry: (service: string) => { shutdown(): Promise<void> } = initializeTelemetry,
): Promise<T> {
    const telemetry = startTelemetry(application.name);
    const lifecycle = new ApplicationLifecycle(application.name, () => telemetry.shutdown());
    try {
        return await application.start(lifecycle);
    } catch (error) {
        lifecycle.failed();
        await telemetry.shutdown();
        throw error;
    }
}
