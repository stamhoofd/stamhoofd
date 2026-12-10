import type { WorkerInfo } from '@playwright/test';
import { TestUtils } from '@stamhoofd/test-utils';
import type { BackendEnvironment } from '@stamhoofd/types/Environment';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { WorkerData } from '../../helpers/worker/WorkerData.js';
import { ApiService } from './ApiService.js';
import { CaddyConfigHelper } from './CaddyConfigHelper.js';
import { DatabaseHelper } from './DatabaseHelper.js';
import type { FrontendProjectName } from './FrontendService.js';
import { FrontendService } from './FrontendService.js';
import type { ServiceProcess } from './ServiceHelper.js';

function getCachePath(workerId: string | number) {
    return path.join(os.tmpdir(), 'stamhoofd-playwright-cache', String(workerId));
}

class WorkerHelperInstance {
    private _isInitialized = false;

    get isInitialized() {
        return this._isInitialized;
    }

    /**
     * Start all the services that are needed for the tests.
     * @param workerInfo
     * @returns
     */
    async startServices(workerInfo: WorkerInfo) {
        const workerId = workerInfo.parallelIndex.toString();

        // start api
        console.log(`Start api for worker ${workerId}...`);
        const apiService = new ApiService(workerId);
        const apiProcess = await apiService.start();
        console.log(`API started for worker ${workerId}.`);

        // start frontend services
        const frontendServiceNames: FrontendProjectName[] = [
            'dashboard',
            'registration',
            'webshop',
        ];

        const frontendProcesses: ServiceProcess[] = [];

        for (const name of frontendServiceNames) {
            const service = new FrontendService(name, workerId);
            const process = await service.start();
            frontendProcesses.push(process);
        }

        console.log(`Frontend processes built for worker ${workerId}.`);

        const allProcesses = [...frontendProcesses, apiProcess];
        console.log(`Services started for worker ${workerId}.`);

        // wait until api is ready
        await apiProcess.wait();
        console.log(`API ready for worker ${workerId}.`);

        await Promise.all(frontendProcesses.map(p => p.wait()));
        console.log(`Frontend processes ready for worker ${workerId}.`);

        return {
            teardown: async () => {
                await fs.rm(getCachePath(workerId), { recursive: true, force: true });

                // kill processes
                // eslint-disable-next-line @typescript-eslint/await-thenable
                await Promise.all(allProcesses.map((p) => {
                    let resolved = false;
                    const promise = p.kill?.();

                    const timeout = setInterval(() => {
                        if (resolved) {
                            return;
                        }
                        console.error('Worker ' + workerId + ' teardown: Waiting for ' + p.name);
                    }, 5_000);

                    return promise?.then((r) => {
                        console.error('Worker ' + workerId + ' teardown: ' + p.name + ' succeeded');
                        resolved = true;
                        clearInterval(timeout);

                        return r;
                    });
                }));
            },
        };
    }

    /**
     * The playwright tests use the test environment in shared/test-utils/src/env.json, with some minor tweaks to domains and ports for multiple playwright workers
     */
    loadEnvironment(options?: { force?: boolean }) {
        if (this._isInitialized && !options?.force) {
            console.log('Environment already loaded');
            return;
        }

        this._isInitialized = true;

        if (!WorkerData.isInWorkerProcess) {
            throw new Error('Loading env not possible: not in a worker process');
        }

        if (WorkerData.id === undefined) {
            throw new Error('WorkerData.id is not set');
        }

        console.log('Loading environment');
        TestUtils.clearPermanentOverrides();
        TestUtils.loadEnvironment();

        const config: Partial<BackendEnvironment> = {
            PORT: CaddyConfigHelper.getPort('api', WorkerData.id),
            singleOrganization: undefined,
            userMode: 'organization',
            domains: {
                dashboard: CaddyConfigHelper.getDomain('dashboard', WorkerData.id),
                registration: {
                    '': CaddyConfigHelper.getDomain('registration', WorkerData.id),
                },
                // For external links, not really used at the moment apart from documentation
                marketing: {
                    '': 'www.be.stamhoofd',
                    'BE': 'www.be.stamhoofd',
                    'NL': 'www.nl.stamhoofd',
                },
                webshop: {
                    '': CaddyConfigHelper.getDomain('webshop', WorkerData.id),
                },
                api: CaddyConfigHelper.getDomain('api', WorkerData.id),
                rendererApi: CaddyConfigHelper.getDomain('renderer', WorkerData.id),
                defaultTransactionalEmail: {
                    '': 'stamhoofd.be',
                    'NL': 'stamhoofd.nl',
                },

                defaultBroadcastEmail: {
                    '': 'stamhoofd.email',
                },

                // Todo: these don't work yet
                webshopCname: CaddyConfigHelper.getDomain('webshop', WorkerData.id),
                registrationCname: {
                    '': CaddyConfigHelper.getDomain('registration', WorkerData.id),
                },
            },
            translationNamespace: 'stamhoofd',
            platformName: 'stamhoofd',
            DB_DATABASE: DatabaseHelper.getDatabaseName(WorkerData.id),
            // Excel exports are written here before they are downloaded; removed on teardown
            CACHE_PATH: getCachePath(WorkerData.id),
            UITPAS_API_CLIENT_SECRET: 'sk_test_test',
            UITPAS_API_CLIENT_ID: 'sk_test_test',
            UITPAS_API_URL: 'https://api-test.uitpas.be',
            // Selects the local Belcotax realm; only the Belcotax tests connect to it
            BELCOTAX_ISSUER: CaddyConfigHelper.getBelcotaxIssuer(),
            BELCOTAX_PRIVATE_KEY: process.env.PLAYWRIGHT_BELCOTAX_PRIVATE_KEY
                ? JSON.parse(process.env.PLAYWRIGHT_BELCOTAX_PRIVATE_KEY)
                : undefined,
        };

        for (const key in config) {
            TestUtils.setPermanentEnvironment(key as keyof BackendEnvironment, config[key as keyof BackendEnvironment]);
        }

        // After the permanent overrides above: clearPermanentOverrides() dropped the ones of the
        // previous load.
        DatabaseHelper.applyCredentials();

        if (STAMHOOFD.singleOrganization) {
            throw new Error('Something went wrong while setting the environment: singleOrganization');
        }

        if (STAMHOOFD.userMode !== 'organization') {
            throw new Error('Something went wrong while setting the environment: userMode');
        }
    }
}

export const WorkerHelper = new WorkerHelperInstance();
