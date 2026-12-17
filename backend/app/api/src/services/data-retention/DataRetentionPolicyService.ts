import { SimpleError } from '@stamhoofd/common-errors';
import type { Organization, User } from '@stamhoofd/models';
import { DataRetentionPolicy, Event, Group, Platform, Webshop } from '@stamhoofd/models';
import type { DataRetentionContext } from '@stamhoofd/structures';
import {
    buildDataRetentionContext,
    canSetDataRetentionTerm,
    DataRetentionOwner,
    DataRetentionSettings,
    DataRetentionTerm,
    getDataRetentionOwner,
    getDataRetentionTermName,
    getDataRetentionWebshopEntry,
    getOwnDataRetentionTerm,
    getReviewedDataRetentionTerm,
    isDataRetentionEnabled,
    validateDataRetentionTerms,
} from '@stamhoofd/structures';

import { Context } from '../../helpers/Context.js';
import { TenantContext } from '../../helpers/TenantContext.js';
import { DataRetentionAuditLogService } from './DataRetentionAuditLogService.js';

type Level = 'platform' | 'organization';

export class DataRetentionPolicyService {
    /**
     * Without an organization in the request, the terms of the platform are used.
     * Only administrators with full access to that level can view or change them.
     */
    static async authenticate() {
        const organization = await Context.setOptionalOrganizationScope();
        const { user } = await Context.authenticate();

        const allowed = organization
            ? await Context.auth.hasFullAccess(organization.id)
            : Context.auth.hasPlatformFullAccess();
        if (!allowed) {
            throw Context.auth.error();
        }

        if (!organization && STAMHOOFD.userMode === 'organization') {
            throw new SimpleError({
                code: 'not_available',
                message: 'Data retention can only be configured per organization in this mode',
                statusCode: 400,
            });
        }

        const platform = await Platform.getSharedStruct();
        if (
            !isDataRetentionEnabled({
                platformFeatureFlags: platform.config.featureFlags,
                organizationFeatureFlags: organization?.privateMeta.featureFlags ?? null,
            })
        ) {
            throw new SimpleError({
                code: 'not_available',
                message: 'Data retention is not enabled',
                human: $t('Bewaartermijnen zijn nog niet beschikbaar.'),
                statusCode: 400,
            });
        }
        return { organization, user };
    }

    /**
     * Record categories of the platform, the organization and the groups of the organization (all periods).
     * The platform level gets the groups of events of the platform, which can belong to any organization.
     * Deleted groups are left out: their answers count as answers to deleted questions.
     */
    static async loadContext(organization: Organization | null): Promise<DataRetentionContext> {
        const platform = await Platform.getSharedStruct();

        const platformEventGroupIds = new Set(
            (
                await Event.select('id', 'groupId')
                    .where('organizationId', null)
                    .whereNot('groupId', null)
                    .fetch()
            ).map((event) => event.groupId!),
        );

        let groups: Group[];
        if (organization) {
            groups = await Group.select()
                .where('organizationId', organization.id)
                .where('deletedAt', null)
                .fetch();
        } else {
            groups = platformEventGroupIds.size
                ? await Group.select()
                      .where('id', [...platformEventGroupIds])
                      .where('deletedAt', null)
                      .fetch()
                : [];
        }

        const webshops = organization
            ? await Webshop.select('id', 'meta', 'products')
                  .where('organizationId', organization.id)
                  .fetch()
            : [];

        return buildDataRetentionContext({
            eventTypes: platform.config.eventTypes,
            webshops: webshops.map((webshop) => getDataRetentionWebshopEntry(webshop)),
            platformCategories: platform.config.recordsConfiguration.recordCategories,
            organizationCategories: organization?.meta.recordsConfiguration.recordCategories ?? [],
            groups: groups.map((group) => ({
                // Answers to the first are stored on the member, to the second on the registration
                recordCategories: [
                    ...group.settings.recordsConfiguration.recordCategories,
                    ...group.settings.recordCategories,
                ],
                isPlatformEvent: platformEventGroupIds.has(group.id),
            })),
        });
    }

    static async getSettings(organization: Organization | null): Promise<DataRetentionSettings> {
        const context = await this.loadContext(organization);
        const platformTerms =
            STAMHOOFD.userMode === 'platform' ? await this.getStoredTerms(null) : [];

        if (!organization) {
            return DataRetentionSettings.create({ platformTerms });
        }

        return DataRetentionSettings.create({
            platformTerms: platformTerms.filter(
                (term) =>
                    getDataRetentionOwner(term.key, STAMHOOFD.userMode, context) ===
                    DataRetentionOwner.Platform,
            ),
            organizationTerms: await this.getStoredTerms(organization.id),
        });
    }

    /**
     * Saves the terms that changed, and logs each change. A term that is the same as before is ignored.
     * Changing a term needs a recent authentication: requireFreshAuthentication is called before anything is saved,
     * and only when a term really changes, so saving a group without changing a term never asks to log in again.
     */
    static async update(
        organization: Organization | null,
        user: User,
        changes: DataRetentionTerm[],
        requireFreshAuthentication: () => Promise<unknown>,
    ) {
        const level: Level = organization ? 'organization' : 'platform';
        const context = await this.loadContext(organization);
        const settings = await this.getSettings(organization);
        const before = settings.getLookup();

        const keys = new Set<string>();
        for (const change of changes) {
            // Otherwise only one of the values is saved, depending on which one is the same as before
            if (keys.has(change.key)) {
                throw new SimpleError({
                    code: 'invalid_field',
                    field: change.key,
                    message: 'A term can only be changed once per request',
                    human: $t('Deze termijn werd twee keer gewijzigd. Probeer opnieuw.'),
                });
            }
            keys.add(change.key);
        }

        const changed = new Map<string, DataRetentionTerm>();
        for (const change of changes) {
            if (!canSetDataRetentionTerm(change.key, level, STAMHOOFD.userMode, context)) {
                throw new SimpleError({
                    code: 'invalid_field',
                    field: change.key,
                    message: 'This term cannot be set on this level',
                    human: $t('Deze termijn kan je hier niet instellen.'),
                });
            }
            if (
                getOwnDataRetentionTerm(change.key, before) !== change.months ||
                getReviewedDataRetentionTerm(change.key, before) !== change.reviewedMonths
            ) {
                changed.set(change.key, change);
            }
        }

        if (changed.size === 0) {
            return;
        }

        validateDataRetentionTerms(
            [...changed.keys()],
            settings.getLookup([...changed.values()]),
            context,
        ).throwIfNotEmpty();

        await requireFreshAuthentication();
        const organizationId = organization?.id ?? null;
        const tenantId = TenantContext.currentOrRoot.tenantId;

        for (const change of changed.values()) {
            const model =
                (await DataRetentionPolicy.select()
                    .where('tenantId', tenantId)
                    .where('organizationId', organizationId)
                    .where('key', change.key)
                    .first(false)) ?? new DataRetentionPolicy();

            model.tenantId = tenantId;
            model.organizationId = organizationId;
            model.key = change.key;
            model.months = change.months;
            model.reviewedMonths = change.reviewedMonths;
            await model.save();

            const name = getDataRetentionTermName(change.key, context);
            const monthsBefore = getOwnDataRetentionTerm(change.key, before);
            if (monthsBefore !== change.months) {
                await DataRetentionAuditLogService.logPolicyChanged(
                    user,
                    model,
                    name,
                    monthsBefore,
                    change.months,
                );
            }
            const reviewedBefore = getReviewedDataRetentionTerm(change.key, before);
            if (reviewedBefore !== change.reviewedMonths) {
                await DataRetentionAuditLogService.logPolicyChanged(
                    user,
                    model,
                    $t('{name} (na laatst nagekeken)', { name }),
                    reviewedBefore,
                    change.reviewedMonths,
                );
            }
        }
    }

    private static async getStoredTerms(
        organizationId: string | null,
    ): Promise<DataRetentionTerm[]> {
        const rows = await DataRetentionPolicy.select()
            .where('tenantId', TenantContext.currentOrRoot.tenantId)
            .where('organizationId', organizationId)
            .fetch();
        return rows.map((row) =>
            DataRetentionTerm.create({
                key: row.key,
                months: row.months,
                reviewedMonths: row.reviewedMonths,
            }),
        );
    }
}
