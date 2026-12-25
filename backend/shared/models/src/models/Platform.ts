import { logs, SeverityNumber } from '@opentelemetry/api';
import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import { column, Database } from '@stamhoofd/node-database';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { QueryableModel } from '@stamhoofd/node-sql';
import {
    AuditLogReplacementDependencies,
    PlatformConfig,
    PlatformPrivateConfig,
    PlatformServerConfig,
    Platform as PlatformStruct,
} from '@stamhoofd/structures';
import { uuidToName } from '@stamhoofd/structures/helpers/uuidToName.js';
import type { Language } from '@stamhoofd/types/Language';
import { deepFreeze } from '@stamhoofd/utility';
import { AsyncLocalStorage } from 'node:async_hooks';
import { isDeepStrictEqual } from 'node:util';
import { v4 as uuidv4 } from 'uuid';
import { RegistrationPeriod } from './RegistrationPeriod.js';

const logger = logs.getLogger('@stamhoofd/models');

export const ROOT_TENANT_ID = '1';

type TenantCache = {
    snapshot: SQLResultNamespacedRow;
    model: Readonly<Platform>;
    struct: PlatformStruct;
    privateStruct: PlatformStruct & { privateConfig: PlatformPrivateConfig };
};

type RequestScope = { reads?: Map<string, Promise<TenantCache>> };

export class Platform extends QueryableModel {
    static table = 'platform';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    /**
     * The tenant this tenant belongs to. Null for a root tenant.
     */
    @column({ type: 'string', nullable: true })
    parentTenantId: string | null = null;

    /**
     * The tenant that charges this tenant for packages, transfer fees, service fees and invoices.
     * Only this may point outside the tenant's own subtree, and only at an ancestor.
     */
    @column({ type: 'string', nullable: true })
    feesTenantId: string | null = null;

    /**
     * Globally unique, shares its namespace with organizations.uri.
     */
    @column({ type: 'string', nullable: true })
    uri: string | null = null;

    @column({ type: 'string', nullable: true })
    domain: string | null = null;

    /** Null for multi-language platforms. */
    @column({ type: 'string', nullable: true })
    language: Language | null = null;

    @column({ type: 'json', decoder: PlatformConfig })
    config: PlatformConfig = PlatformConfig.create({});

    @column({ type: 'string' })
    periodId: string;

    @column({ type: 'string', nullable: true })
    previousPeriodId: string | null = null;

    @column({ type: 'string', nullable: true })
    nextPeriodId: string | null = null;

    @column({ type: 'string', nullable: true })
    membershipOrganizationId: string | null = null;

    @column({ type: 'json', decoder: PlatformPrivateConfig })
    privateConfig: PlatformPrivateConfig = PlatformPrivateConfig.create({});

    /**
     * Invisible data for the frontend / structs - no matter your auhtorization level
     */
    @column({ type: 'json', decoder: PlatformServerConfig })
    serverConfig: PlatformServerConfig = PlatformServerConfig.create({});

    /**
     * Throws an error if userMode is not platform.
     * The period id of the platform should almost never be used if the userMode is not platform.
     * By throwing an error, we prevent accidental usage of the period id.
     */
    get periodIdIfPlatform() {
        if (STAMHOOFD.userMode === 'platform') {
            return this.periodId;
        }

        throw new SimpleError({
            code: 'only_platform',
            message: 'Period id should only be used if userMode is platform',
            human: $t('%1AD'),
        });
    }

    private static caches: Map<string, TenantCache> = new Map();
    private static requestScope = new AsyncLocalStorage<RequestScope>();

    /**
     * Share each tenant's first read until the request finishes or writes new settings.
     * Detached work inherits the async context, so the cache expires when `run` settles.
     */
    static async withRequestCache<T>(run: () => Promise<T>): Promise<T> {
        const scope: RequestScope = { reads: new Map() };
        try {
            return await this.requestScope.run(scope, run);
        } finally {
            // Detached jobs inherit the scope, even after the response has been sent.
            delete scope.reads;
        }
    }

    /** Warm the current request's tenant cache without publishing a transaction's snapshot. */
    static async preloadForRequest() {
        if (this.requestScope.getStore()?.reads && !Database.instance.isInTransaction()) {
            await this.getShared();
        }
    }

    static async getStructForTenant(tenantId: string): Promise<PlatformStruct> {
        const struct = (await this.getCache(tenantId)).struct;

        if (struct.privateConfig) {
            throw new Error('[Platform] Failed to load platform shared struct');
        }

        return struct;
    }

    static async getSharedStruct(): Promise<PlatformStruct> {
        return await this.getStructForTenant(ROOT_TENANT_ID);
    }

    async setPreviousPeriodId() {
        const period = await RegistrationPeriod.getByID(this.periodId);
        this.previousPeriodId = period?.previousPeriodId ?? null;
        this.nextPeriodId = period?.nextPeriodId ?? null;
    }

    static async getPrivateStructForTenant(
        tenantId: string,
    ): Promise<PlatformStruct & { privateConfig: PlatformPrivateConfig }> {
        const privateStruct = (await this.getCache(tenantId)).privateStruct;

        if (!privateStruct.privateConfig) {
            throw new Error('[Platform] Failed to load platform shared private struct');
        }

        return privateStruct;
    }

    static async getSharedPrivateStruct(): Promise<
        PlatformStruct & { privateConfig: PlatformPrivateConfig }
    > {
        return await this.getPrivateStructForTenant(ROOT_TENANT_ID);
    }

    /**
     * Both columns are nullable. Blank input is rejected so a caller cannot ask for "the tenant with
     * no uri" — SQL would not match NULL with '=' anyway, but an explicit reject beats relying on it.
     */
    static async getByURI(uri: string): Promise<Platform | undefined> {
        if (!uri) {
            return undefined;
        }

        return (await this.select().where('uri', uri).first(false)) ?? undefined;
    }

    static async getByDomain(domain: string): Promise<Platform | undefined> {
        if (!domain) {
            return undefined;
        }

        return (await this.select().where('domain', domain).first(false)) ?? undefined;
    }

    /** Load an editable tenant. Only the root tenant is created on first use. */
    static async getForEditing(tenantId: string = ROOT_TENANT_ID): Promise<Platform> {
        const existing = await this.getByID(tenantId);
        if (existing) {
            return existing;
        }
        if (tenantId !== ROOT_TENANT_ID) {
            throw new SimpleError({
                code: 'tenant_not_found',
                message: 'Tenant ' + tenantId + ' not found',
                statusCode: 404,
            });
        }

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Creating new platform',
        });

        const model = new Platform();
        model.id = tenantId;
        model.feesTenantId = model.id;
        model.uri = STAMHOOFD.platformName;
        model.domain = STAMHOOFD.domains.dashboard ?? null;

        if (STAMHOOFD.userMode === 'platform') {
            model.periodId = (await RegistrationPeriod.all())[0].id;
        } else {
            const period = await RegistrationPeriod.select()
                .where('organizationId', null)
                .first(true);
            model.periodId = period.id;
        }

        return model.insertOrGet(['id']);
    }

    static async getForTenant(tenantId: string): Promise<Readonly<Platform> & { save: never }> {
        return (await this.getCache(tenantId)).model as any;
    }

    static async getShared(): Promise<Readonly<Platform> & { save: never }> {
        return await this.getForTenant(ROOT_TENANT_ID);
    }

    private static async readSnapshot(tenantId: string) {
        // A single statement sees the tenant and its dependencies at the same point in time,
        // including changes made by older processes that only clear their own caches.
        const parentColumns = this.selectColumnsWithout('parent', 'privateConfig', 'serverConfig');
        const [rows] = await Database.select(
            `SELECT tenant.*, period.*, ${parentColumns}, parentPeriod.*
             FROM platform tenant
             LEFT JOIN registration_periods period ON period.id = tenant.periodId
             LEFT JOIN platform parent ON parent.id = tenant.parentTenantId COLLATE utf8mb4_0900_ai_ci
             LEFT JOIN registration_periods parentPeriod ON parentPeriod.id = parent.periodId
             WHERE tenant.id = ?`,
            [tenantId],
        );
        return rows[0];
    }

    private static async getCache(tenantId: string): Promise<TenantCache> {
        // A transaction has its own view of the rows. Never share uncommitted changes.
        if (Database.instance.getTransactionConnection()) {
            return this.readCache(tenantId, false);
        }
        const reads = this.requestScope.getStore()?.reads;
        if (!reads) {
            return this.readCache(tenantId, true);
        }
        let read = reads.get(tenantId);
        if (!read) {
            read = this.readCache(tenantId, true);
            reads.set(tenantId, read);
        }
        return read;
    }

    private static async readCache(tenantId: string, publish: boolean): Promise<TenantCache> {
        const before = this.caches.get(tenantId);
        let snapshot = await this.readSnapshot(tenantId);
        if (!snapshot) {
            // Preserve root bootstrapping and the tenant_not_found error for unknown tenants.
            await this.getForEditing(tenantId);
            snapshot = await this.readSnapshot(tenantId);
            if (!snapshot) {
                throw new Error('[Platform] Failed to load caches for tenant ' + tenantId);
            }
        }

        const cached = this.caches.get(tenantId);
        if (cached && isDeepStrictEqual(cached.snapshot, snapshot)) {
            return cached;
        }
        // A slower read must not replace a cache refreshed or cleared while it was in flight.
        return this.buildCache(snapshot, publish && before === cached);
    }

    static async loadCachesForTenant(tenantId: string): Promise<void> {
        await this.getCache(tenantId);
    }

    static async loadCaches(): Promise<void> {
        await this.loadCachesForTenant(ROOT_TENANT_ID);
    }

    private static buildCache(snapshot: SQLResultNamespacedRow, publish: boolean): TenantCache {
        const model = this.fromRow(snapshot.tenant)!;
        const period = RegistrationPeriod.fromRow(snapshot.period);
        const struct = PlatformStruct.create({
            ...model,
            period: period?.getStructure() ?? undefined,
            parentTenant: this.getParentStruct(model, snapshot),
        });

        // We clone to avoid the chance of updating the platform model
        const privateStruct = struct.clone() as PlatformStruct & {
            privateConfig: PlatformPrivateConfig;
        };

        const clone = struct.clone();
        clone.privateConfig = null;

        deepFreeze(model);
        const cache = { snapshot, model, struct: clone, privateStruct };
        if (!publish) {
            return cache;
        }

        if (model.id === ROOT_TENANT_ID) {
            // Audit logs render uuids from a bare id, so they cannot receive a platform through their
            // call chain. Bind the resolver to the struct we are about to cache, so it is refreshed
            // together with the caches. Uses the public struct on purpose: resolving privateConfig
            // roles would change the names that get persisted in audit logs.
            // Still process-wide: it becomes tenant-aware once a request carries its tenant.
            AuditLogReplacementDependencies.uuidToName = (uuid) => uuidToName(uuid, clone);
        }

        this.caches.set(model.id, cache);
        return cache;
    }

    /**
     * The immediate parent, without its own parent and without its private config.
     *
     * Reads the parent row directly instead of going through its cache: that keeps this one query
     * deep, so a parentTenantId cycle cannot recurse, and it cannot hand a child tenant the parent's
     * privateConfig.
     */
    private static getParentStruct(
        model: Platform,
        snapshot: SQLResultNamespacedRow,
    ): PlatformStruct | null {
        if (!model.parentTenantId) {
            return null;
        }

        const parent = this.fromRow(snapshot.parent);
        if (!parent) {
            void reportException({
                error: new Error('Tenant parent is missing'),
                boundary: 'backend.platform.parent_tenant',
                logger,
                body: 'Tenant has an unknown parentTenantId',
            });
            return null;
        }

        const parentPeriod = RegistrationPeriod.fromRow(snapshot.parentPeriod);

        return PlatformStruct.create({
            ...parent,
            period: parentPeriod?.getStructure() ?? undefined,
            parentTenant: null,
            privateConfig: null,
        });
    }

    static async clearCacheForTenant(tenantId: string) {
        await Database.afterCommit(async () => {
            await this.clearCacheForTenantWithoutRefresh(tenantId);
            await this.loadCachesForTenant(tenantId);
        });
    }

    static async clearCacheForTenantWithoutRefresh(tenantId: string) {
        // Children may include this tenant's public settings.
        this.requestScope.getStore()?.reads?.clear();
        this.caches.delete(tenantId);
    }

    static async clearCache() {
        await this.clearCacheForTenant(ROOT_TENANT_ID);
    }

    static async clearCacheWithoutRefresh() {
        await this.clearCacheForTenantWithoutRefresh(ROOT_TENANT_ID);
    }

    override async save(...args: Parameters<QueryableModel['save']>) {
        let update = false;
        if (this.existsInDatabase) {
            update = true;
        }
        const s = await super.save(...args);

        if (update) {
            await Platform.clearCacheForTenant(this.id);
        }

        return s;
    }
}
