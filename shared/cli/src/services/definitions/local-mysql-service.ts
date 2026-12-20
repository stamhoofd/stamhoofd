import type { LocalMysqlSettings } from '../../config/mysql-mode.js';
import { localMysqlNotRunningMessage } from '../../config/mysql-mode.js';
import { localhostPort } from '../../config/shared-service-config.js';
import { isPortListening } from '../../runtime/port-probe.js';
import type { ServiceStartResult, ServiceStatus, SharedServiceDefinition } from '../service.js';

/**
 * The MySQL of the `local` MySQL mode: a server the user runs on this machine. stam only checks that
 * it listens; it never starts or stops it.
 */
export class LocalMysqlService implements SharedServiceDefinition {
    readonly key = 'mysql';
    readonly name = 'MySQL (local)';

    constructor(private readonly settings: LocalMysqlSettings) {}

    /** The password stays out of the status table: it is not a public default like root/root. */
    getLogin(): string {
        return `${this.settings.user} / ${this.settings.password === '' ? '(no password)' : '***'}`;
    }

    async status(): Promise<ServiceStatus> {
        return {
            name: this.name,
            running: await isPortListening(this.settings.port),
            detail: localhostPort(this.settings.port),
            login: this.getLogin(),
        };
    }

    async start(): Promise<ServiceStartResult> {
        if (!(await isPortListening(this.settings.port))) {
            throw new Error(localMysqlNotRunningMessage(this.settings));
        }
        return { message: `Using the local MySQL on ${localhostPort(this.settings.port)}` };
    }

    stop(): Promise<string> {
        return Promise.resolve(
            `Left the local MySQL on ${localhostPort(this.settings.port)} running: stam does not manage it`,
        );
    }
}
