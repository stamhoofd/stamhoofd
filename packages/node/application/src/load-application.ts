import { pathToFileURL } from 'node:url';
import type { Application } from './application.js';

/** Loads the local module chosen by the launcher, relative to the app's working directory. */
export async function loadApplication(path: string | undefined): Promise<Application> {
    if (!path) throw new Error('Expected a path to the application module.');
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
