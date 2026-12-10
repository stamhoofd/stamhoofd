import { registerCron } from '@stamhoofd/crons';
import type { CronJobResult } from '@stamhoofd/crons';
import { ROOT_TENANT_ID } from '@stamhoofd/models';

import { TenantContext } from '../../helpers/TenantContext.js';

/**
 * Wraps a cron in the current root-only scope, preserving the callback's result.
 *
 * ⚠️ It does **not** fan out over tenants yet, and it must not start doing so before the crons using
 * it keep their throttling per tenant. Most of them hold module level state (`lastRunDate`,
 * `lastFullRun`, a saved iterator) to run once a day or to resume a cursor. Called once per tenant in
 * a loop, the first tenant would set that state and every other tenant would be skipped for the rest
 * of the day — or worse, share the cursor.
 */
export function withAllTenantsScope<T>(method: () => Promise<T>): () => Promise<T> {
    return () => TenantContext.run(ROOT_TENANT_ID, method);
}

/** Run platform-wide work once under the root tenant, preserving its result. */
export function withRootTenantScope<T>(method: () => Promise<T>): () => Promise<T> {
    return () => TenantContext.run(ROOT_TENANT_ID, method);
}

/**
 * Register tenant-owned work. See {@link withAllTenantsScope} for the current scope and
 * {@link registerCron} for job options and completion results.
 */
export function registerTenantCron(
    name: string,
    method: () => Promise<CronJobResult>,
    options?: Parameters<typeof registerCron>[2],
): void {
    registerCron(name, withAllTenantsScope(method), options);
}

/**
 * Register root-tenant-only work with the options and completion results of {@link registerCron}.
 */
export function registerRootTenantCron(
    name: string,
    method: () => Promise<CronJobResult>,
    options?: Parameters<typeof registerCron>[2],
): void {
    registerCron(name, withRootTenantScope(method), options);
}
