import { reportBrowserException } from '#errors/reportCaughtException';
import { useFetchOrganizationRegistrationPeriods } from '#hooks/networking/useFetchOrganizationRegistrationPeriods';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import type { EmailRecipientSubfilter, Organization, RegistrationPeriodList, StamhoofdFilter } from '@stamhoofd/structures';
import { WebshopPreview } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import type { ComputedRef, Ref } from 'vue';
import { computed, shallowRef } from 'vue';
import { useAdvancedMemberWithRegistrationsBlobUIFilterBuilders } from '../../filters/filter-builders/members';
import { getWebshopOrderUIFilterBuilders } from '../../filters/filter-builders/orders';
import { useGetOrganizationUIFilterBuilders } from '../../filters/filter-builders/organizations';
import { usePaymentsUIFilterBuilders } from '../../filters/filter-builders/payments';
import { useAdvancedRegistrationWithMemberUIFilterBuilders } from '../../filters/filter-builders/registrations-with-member';
import { getCachedOutstandingBalanceUIFilterBuilders, getDiscountCodesUIFilterBuilders, getDocumentsUIFilterBuilders } from '../../filters/filterBuilders';
import type { UIFilterBuilder } from '../../filters/UIFilter';
import type { RecipientConditionContext, RecipientFilterNames } from '../emailRecipientConditions';
import { readImplicitRecipientConditions } from '../emailRecipientConditions';
import type { EmailRecipientPills } from '../emailRecipientPills';
import { getEmailRecipientPills, getStoredFilterPills } from '../emailRecipientPills';

/**
 * The names of the groups, periods, webshops, tags and responsibilities that are known in this context.
 * The other periods of the organization load when a group or period is not found in its current period.
 */
export function useRecipientFilterNames(): RecipientFilterNames {
    const organization = useOrganization();
    const platform = usePlatform();
    // Only called with an organization
    const fetchOrganizationPeriods = useFetchOrganizationRegistrationPeriods({ organization: organization as Ref<Organization> });
    const otherPeriods = shallowRef<RegistrationPeriodList | null>(null);
    let requested = false;

    function loadOtherPeriods() {
        if (requested || !organization.value) {
            return;
        }
        requested = true;
        fetchOrganizationPeriods({ shouldRetry: false }).then((periods) => {
            otherPeriods.value = periods;
        }).catch((error: unknown) => {
            // The pills show how many groups or periods there are instead of their names
            reportBrowserException('browser.components.email_recipient_filter_names', error);
        });
    }

    function getOrganizationPeriods() {
        const current = organization.value?.period;
        return [...(current ? [current] : []), ...(organization.value?.periods?.organizationPeriods ?? []), ...(otherPeriods.value?.organizationPeriods ?? [])];
    }

    return {
        group(id) {
            for (const period of getOrganizationPeriods()) {
                const group = period.groups.find(g => g.id === id);
                if (group) {
                    return group.settings.name.toString();
                }
            }
            loadOtherPeriods();
            return null;
        },
        period(id) {
            const periods = [platform.value.period, ...getOrganizationPeriods().map(p => p.period), ...(organization.value?.periods?.periods ?? []), ...(otherPeriods.value?.periods ?? [])];
            const period = periods.find(p => p.id === id);
            if (period) {
                return period.nameShort;
            }
            loadOtherPeriods();
            return null;
        },
        webshop(id) {
            return organization.value?.webshops.find(w => w.id === id)?.meta.name ?? null;
        },
        tag(id) {
            return platform.value.config.tags.find(t => t.id === id)?.name ?? null;
        },
        responsibility(id) {
            const responsibilities = [...platform.value.config.responsibilities, ...(organization.value?.privateMeta?.responsibilities ?? [])];
            return responsibilities.find(r => r.id === id)?.name ?? null;
        },
    };
}

/**
 * The id a table limits its rows to, such as the webshop of the orders table: the value at the path in the required
 * filter of the table, which is one of the filters that all have to match.
 */
function findRequiredId(filter: StamhoofdFilter | null, path: string[]): string | null {
    if (Array.isArray(filter)) {
        for (const part of filter) {
            const id = findRequiredId(part, path);
            if (id) {
                return id;
            }
        }
        return null;
    }
    if (typeof filter !== 'object' || filter === null) {
        return null;
    }
    let value: unknown = filter;
    for (const key of path) {
        value = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
    }
    if (typeof value === 'string') {
        return value;
    }
    return '$and' in filter ? findRequiredId(filter.$and, path) : null;
}

/**
 * The first period a stored filter names, at any depth. The required filter of a table of a period names it, and so
 * does a filter on the current registration, which is stored with the period of its table.
 */
function findPeriodId(filter: unknown): string | null {
    if (typeof filter !== 'object' || filter === null) {
        return null;
    }
    if (!Array.isArray(filter) && typeof (filter as Record<string, unknown>).periodId === 'string') {
        return (filter as Record<string, string>).periodId;
    }
    for (const value of Object.values(filter)) {
        const periodId = findPeriodId(value);
        if (periodId) {
            return periodId;
        }
    }
    return null;
}

/**
 * The main filter group of the table an email to this kind of recipient is started from, to read the filters the
 * administrator chose in that table.
 */
function useRecipientFilterBuilder(subfilter: () => EmailRecipientSubfilter): ComputedRef<UIFilterBuilder | null> {
    const organization = useOrganization();

    // The kind of recipient of a stored filter never changes
    switch (subfilter().type) {
        case EmailRecipientFilterType.Members:
        case EmailRecipientFilterType.MemberParents:
        case EmailRecipientFilterType.MemberUnverified: {
            // A filter on the current registration is stored for the period of the table, which is not always the
            // current period, so it is read with the filters of that period
            const periodId = findPeriodId(subfilter().filter);
            const { filterBuilders } = useAdvancedMemberWithRegistrationsBlobUIFilterBuilders({ scope: periodId ? { type: 'limited', periodId } : { type: 'all' } });
            return computed(() => filterBuilders.value[0]);
        }
        case EmailRecipientFilterType.RegistrationMembers:
        case EmailRecipientFilterType.RegistrationParents:
        case EmailRecipientFilterType.RegistrationUnverified: {
            // The registrations table of one group also filters on the prices, options and questions of that group.
            // They are only known for a group in a period the organization already loaded.
            const groupId = findRequiredId(subfilter().filter, ['groupId']);
            const periods = organization.value ? [organization.value.period, ...(organization.value.periods?.organizationPeriods ?? [])] : [];
            const groupPeriod = periods.find(period => period.groups.some(group => group.id === groupId)) ?? null;
            const group = groupPeriod?.groups.find(g => g.id === groupId) ?? null;
            const periodId = findPeriodId(subfilter().filter) ?? group?.periodId ?? null;
            const { filterBuilders } = useAdvancedRegistrationWithMemberUIFilterBuilders({ multipleGroups: !group, currentGroup: group, currentGroupPeriod: groupPeriod, periodId });
            return computed(() => filterBuilders.value[0]);
        }
        case EmailRecipientFilterType.Orders:
            return computed(() => {
                const webshopId = findRequiredId(subfilter().filter, ['webshopId']);
                // The questions and products of the webshop are only known for a webshop of this organization
                const webshop = organization.value?.webshops.find(w => w.id === webshopId) ?? WebshopPreview.create({});
                return getWebshopOrderUIFilterBuilders(webshop)[0];
            });
        case EmailRecipientFilterType.ReceivableBalances:
            return computed(() => getCachedOutstandingBalanceUIFilterBuilders()[0]);
        case EmailRecipientFilterType.Documents:
            return computed(() => getDocumentsUIFilterBuilders()[0]);
        case EmailRecipientFilterType.Organizations: {
            const { getOrganizationUIFilterBuilders } = useGetOrganizationUIFilterBuilders();
            return computed(() => getOrganizationUIFilterBuilders()[0]);
        }
        case EmailRecipientFilterType.WebshopDiscountCodes:
            return computed(() => getDiscountCodesUIFilterBuilders()[0]);
        case EmailRecipientFilterType.Payment:
        case EmailRecipientFilterType.PaymentOrganization: {
            const filterBuilders = usePaymentsUIFilterBuilders();
            return computed(() => filterBuilders[0]);
        }
    }
    // A type added by a newer version
    return computed(() => null);
}

/**
 * Who one stored recipient filter of an email selects, as the kind of recipient and read-only pills.
 * The stored filter of an email does not change: the filters of its table are chosen once.
 * @param organizationId The organization the email belongs to.
 * @param names Shared by the recipient filters of an email, so its groups and periods load once.
 */
export function useEmailRecipientPills(subfilter: () => EmailRecipientSubfilter, organizationId: () => string | null, names: RecipientFilterNames): ComputedRef<EmailRecipientPills> {
    const builder = useRecipientFilterBuilder(subfilter);

    // Members can be selected by the organizations they have a responsibility in
    const isMemberType = [EmailRecipientFilterType.Members, EmailRecipientFilterType.MemberParents, EmailRecipientFilterType.MemberUnverified].includes(subfilter().type);
    const organizationBuilders = isMemberType ? useGetOrganizationUIFilterBuilders() : null;

    return computed(() => {
        const context: RecipientConditionContext = { names, organizationId: organizationId() };
        if (organizationBuilders) {
            context.getOrganizationPills = (filter) => {
                const { pills, rest } = readImplicitRecipientConditions(EmailRecipientFilterType.Organizations, filter, context);
                return [...pills, ...getStoredFilterPills(rest, organizationBuilders.getOrganizationUIFilterBuilders()[0])];
            };
        }
        return getEmailRecipientPills(subfilter(), builder.value, context);
    });
}
