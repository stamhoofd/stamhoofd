import { errorDiagnostics } from '@stamhoofd/common-errors';
import type { ApplicationLifecycle } from '@stamhoofd/node-application';
import { Router, RouterServer } from '@stamhoofd/node-endpoints';
import { LogMiddleware } from '@stamhoofd/backend-middleware';
import { Country } from '@stamhoofd/types/Country';
import { Geolocator } from './classes/Geolocator.js';

// Set timezone!
process.env.TZ = 'UTC';
Error.stackTraceLimit = 50;

// Quick check
if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

export const boot = async (lifecycle: ApplicationLifecycle) => {
    await Geolocator.shared.load(import.meta.dirname + '/data/belgium.csv', Country.Belgium);

    // Netherlands not needed, because it is the current default
    // await Geolocator.shared.load(import.meta.dirname+"/data/netherlands.csv", Country.Netherlands)

    console.log('Initialising server...');
    const router = new Router();
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints');
    await router.loadAllEndpoints(import.meta.dirname + '/endpoints/*');

    const routerServer = new RouterServer(router);
    routerServer.verbose = false;
    routerServer.listen(STAMHOOFD.PORT ?? 9090);

    // Send the app version along
    routerServer.addRequestMiddleware(LogMiddleware);

    let shuttingDown = false;
    const shutdown = async () => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log('Shutting down...');
        // Disable keep alive
        routerServer.defaultHeaders = Object.assign(routerServer.defaultHeaders, {
            Connection: 'close',
        });
        if (routerServer.server) {
            routerServer.server.headersTimeout = 5000;
            routerServer.server.keepAliveTimeout = 1;
        }

        try {
            await routerServer.close();
            console.log('HTTP server stopped');
        } catch (error) {
            console.error('Failed to stop HTTP server:', errorDiagnostics(error));
        }

        await lifecycle.close();

        // Should not be needed, but added for security as sometimes a promise hangs somewhere
        process.exit(0);
    };

    process.on('SIGTERM', () => {
        console.info('SIGTERM signal received.');
        shutdown().catch((error) => {
            console.error('Shutdown failed', errorDiagnostics(error));
            process.exit(1);
        });
    });

    process.on('SIGINT', () => {
        console.info('SIGINT signal received.');
        shutdown().catch((error) => {
            console.error('Shutdown failed', errorDiagnostics(error));
            process.exit(1);
        });
    });
    await lifecycle.ready(routerServer.server);
};
