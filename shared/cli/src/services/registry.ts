import type { MysqlTarget } from '../config/mysql-mode.js';
import { MysqlMode, resolveMysqlTarget } from '../config/mysql-mode.js';
import { caddyService } from './definitions/caddy-service.js';
import { corednsService } from './definitions/coredns-service.js';
import { LocalMysqlService } from './definitions/local-mysql-service.js';
import { maildevService } from './definitions/maildev-service.js';
import { mysqlService } from './definitions/mysql-service.js';
import { rustfsService } from './definitions/rustfs-service.js';
import type { SharedServiceDefinition } from './service.js';

/** The MySQL service of a MySQL mode: the shared container, or the MySQL running on this machine. */
export function mysqlServiceFor(
    target: MysqlTarget = resolveMysqlTarget(),
): SharedServiceDefinition {
    if (target.mode === MysqlMode.Local) {
        return new LocalMysqlService(target);
    }
    return mysqlService;
}

/** The shared services, in start order. Resolves the MySQL mode of this computer by default. */
export function sharedServiceDefinitions(
    target: MysqlTarget = resolveMysqlTarget(),
): SharedServiceDefinition[] {
    return [corednsService, caddyService, mysqlServiceFor(target), maildevService, rustfsService];
}

/**
 * The shared services a `stam dev` session stops when it started them. In the shared MySQL mode the
 * MySQL container keeps running, because tests in other worktrees use it.
 */
export function sharedServicesStoppedWithDevSession(
    target: MysqlTarget = resolveMysqlTarget(),
): SharedServiceDefinition[] {
    const services = sharedServiceDefinitions(target);
    if (target.mode !== MysqlMode.Shared) {
        return services;
    }
    return services.filter((service) => service.key !== mysqlService.key);
}
