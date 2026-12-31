import { reportBrowserException } from '#errors/reportCaughtException';
import { useFetchRegistrationPeriods } from '#hooks/networking/useFetchRegistrationPeriods';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import type { EmailPreview, EmailRecipientSubfilter, PlatformMember, RegistrationPeriod, StamhoofdFilter } from '@stamhoofd/structures';
import { GroupType, WebshopPreview } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { Formatter } from '@stamhoofd/utility';
import type { ComputedRef } from 'vue';
import { computed, ref, shallowRef } from 'vue';
import { ColorHelper } from '../../ColorHelper.ts';
import { useDocumentTemplatesObjectFetcher } from '../../fetchers/useDocumentTemplatesObjectFetcher';
import { useEventsObjectFetcher } from '../../fetchers/useEventsObjectFetcher';
import { useGroupsObjectFetcher } from '../../fetchers/useGroupsObjectsFetcher';
import { useMembersObjectFetcher } from '../../fetchers/useMembersObjectFetcher';
import { useOrganizationsObjectFetcher } from '../../fetchers/useOrganizationsObjectFetcher';
import { useRegistrationsObjectFetcher } from '../../fetchers/useRegistrationsObjectFetcher';
import { useWebshopOrdersObjectFetcher } from '../../fetchers/useWebshopOrdersObjectFetcher';
import { useAdvancedMemberWithRegistrationsBlobUIFilterBuilders } from '../../filters/filter-builders/members';
import { getWebshopOrderUIFilterBuilders } from '../../filters/filter-builders/orders';
import { useGetOrganizationUIFilterBuilders } from '../../filters/filter-builders/organizations';
import { usePaymentsUIFilterBuilders } from '../../filters/filter-builders/payments';
import { useAdvancedRegistrationWithMemberUIFilterBuilders } from '../../filters/filter-builders/registrations-with-member';
import { getCachedOutstandingBalanceUIFilterBuilders, getDiscountCodesUIFilterBuilders, getDocumentsUIFilterBuilders } from '../../filters/filterBuilders';
import type { UIFilterBuilder } from '../../filters/UIFilter';
import { withoutWaitingListPrefix } from '../../filters/relation-fetchers/groups';
import { getGroupSquarePhoto } from '../../thumbnails/groupSquarePhoto';
import { getGroupInitials, getOrganizationInitials } from '../../thumbnails/thumbnailInitials';
import type { RecipientConditionContext, RecipientFilterObjects } from '../emailRecipientConditions';
import { readIds } from '../emailRecipientConditions';
import type { EmailRecipientSelection } from '../emailRecipientPills';
import { getEmailRecipientSelections } from '../emailRecipientPills';
import type { RecipientObject } from '../recipientObjects';
import { useObjectsById } from './useObjectsById';

function getMemberObject(member: PlatformMember): RecipientObject {
    const { details } = member.patchedMember;
    return { name: details.name, memberId: member.id, initials: { letters: details.getShortCode(2), color: ColorHelper.getColorForId(member.id) } };
}

/**
 * The groups, periods, webshops, document templates, tags, responsibilities, members, orders and organizations a recipient filter refers to.
 * What the session does not have, such as an activity or a group of another period, loads when it is asked for.
 */
function useRecipientFilterObjects(email: () => EmailPreview): RecipientFilterObjects & { isOtherOrganization: ComputedRef<boolean>; loading: ComputedRef<boolean> } {
    const organization = useOrganization();
    const isOtherOrganization = computed(() => email().organizationId !== null && email().organizationId !== organization.value?.id);
    const platform = usePlatform();
    const loadedGroups = useObjectsById(useGroupsObjectFetcher(), 'id', group => group.id);
    const loadedActivities = useObjectsById(useEventsObjectFetcher(), 'groupId', event => event.group?.id ?? null);
    const loadedTemplates = useObjectsById(useDocumentTemplatesObjectFetcher(), 'id', template => template.id);
    const loadedMembers = useObjectsById(useMembersObjectFetcher(), 'id', member => member.id, () => {
        const groupId = getGroupCondition(email(), ['registrations', '$elemMatch', 'groupId']);
        return groupId ? { registrations: { $elemMatch: { groupId } } } : null;
    });
    const loadedRegistrations = useObjectsById(useRegistrationsObjectFetcher(), 'id', registration => registration.id, () => {
        const groupId = getGroupCondition(email(), ['groupId']);
        return groupId ? { groupId } : null;
    });
    const loadedOrders = useObjectsById(useWebshopOrdersObjectFetcher(), 'id', order => order.id);
    const loadedOrganizations = useObjectsById(useOrganizationsObjectFetcher(), 'id', organization => organization.id);
    const fetchRegistrationPeriods = useFetchRegistrationPeriods();
    const otherPeriods = shallowRef<RegistrationPeriod[] | null>(null);
    let requestedPeriods = false;
    const loadingPeriods = ref(false);

    function loadOtherPeriods() {
        if (requestedPeriods) {
            return;
        }
        requestedPeriods = true;
        loadingPeriods.value = true;
        fetchRegistrationPeriods({ shouldRetry: false }).then((periods) => {
            otherPeriods.value = periods;
        }).catch((error: unknown) => {
            // The email shows how many periods there are instead of their names
            reportBrowserException('browser.components.email_recipient_filter_names', error);
        }).finally(() => {
            loadingPeriods.value = false;
        });
    }

    return {
        isOtherOrganization,
        loading: computed(() => loadingPeriods.value || [loadedGroups, loadedActivities, loadedTemplates, loadedMembers, loadedRegistrations, loadedOrders, loadedOrganizations].some(objects => objects.loading.value)),
        group(id) {
            const group = organization.value?.period.groups.find(g => g.id === id) ?? loadedGroups.get(id);
            if (!group) {
                return null;
            }
            if (group.type === GroupType.EventRegistration) {
                const event = loadedActivities.get(id);
                return { name: (event?.name ?? group.settings.name).toString(), icon: 'calendar', image: event?.meta.coverPhoto ?? null };
            }
            const name = group.settings.name.toString();
            const periodName = organization.value && group.periodId !== organization.value.period.period.id ? group.settings.period?.nameShort : null;
            return {
                name: periodName ? `${name} (${periodName})` : name,
                image: getGroupSquarePhoto(group, platform.value),
                initials: getGroupInitials(group, withoutWaitingListPrefix(name)),
            };
        },
        period(id) {
            const periods = [platform.value.period, ...(organization.value ? [organization.value.period.period] : []), ...(organization.value?.periods?.periods ?? []), ...(otherPeriods.value ?? [])];
            const period = periods.find(p => p.id === id);
            if (period) {
                return { name: period.nameShort };
            }
            loadOtherPeriods();
            return null;
        },
        webshop(id) {
            const webshop = organization.value?.webshops.find(w => w.id === id);
            return webshop ? { name: webshop.meta.name.toString(), icon: 'basket', image: webshop.meta.coverPhoto } : null;
        },
        template(id) {
            // Only the organization itself can load its documents and orders
            const template = isOtherOrganization.value ? null : loadedTemplates.get(id);
            return template ? { name: template.settings.name, icon: 'file-filled' } : null;
        },
        tag(id) {
            const tag = platform.value.config.tags.find(t => t.id === id);
            return tag ? { name: tag.name } : null;
        },
        responsibility(id) {
            const responsibilities = [...platform.value.config.responsibilities, ...(organization.value?.privateMeta?.responsibilities ?? [])];
            const responsibility = responsibilities.find(r => r.id === id);
            return responsibility ? { name: responsibility.name } : null;
        },
        member(id) {
            const member = loadedMembers.get(id);
            return member ? getMemberObject(member) : null;
        },
        registration(id) {
            const registration = loadedRegistrations.get(id);
            return registration ? getMemberObject(registration.member) : null;
        },
        order(id) {
            const order = isOtherOrganization.value ? null : loadedOrders.get(id);
            if (!order) {
                return null;
            }
            const { customer } = order.data;
            const number = $t('%a1G', { number: order.number?.toString() ?? '' }).trim();
            const letters = Formatter.firstLetters(customer.name, 1);
            return {
                name: customer.name.trim() || number,
                rightText: customer.name.trim() ? number : undefined,
                initials: letters ? { letters, color: ColorHelper.getColorForId(order.id) } : null,
                parentName: organization.value?.webshops.find(w => w.id === order.webshopId)?.meta.name.toString(),
            };
        },
        organization(id) {
            const organization = loadedOrganizations.get(id);
            return organization ? { name: organization.name, icon: 'group', image: organization.meta.squareLogo, initials: getOrganizationInitials(organization) } : null;
        },
    };
}

/**
 * The ids a table limits its rows to, such as the webshop of the orders table: the value at the path in the required
 * filter of the table, which is one of the filters that all have to match.
 */
function findRequiredIds(filter: StamhoofdFilter | null, path: string[]): string[] | null {
    if (Array.isArray(filter)) {
        for (const part of filter) {
            const ids = findRequiredIds(part, path);
            if (ids) {
                return ids;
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
    return readIds(value) ?? ('$and' in filter ? findRequiredIds(filter.$and, path) : null);
}

function findRequiredId(filter: StamhoofdFilter | null, path: string[]): string | null {
    const ids = findRequiredIds(filter, path);
    return ids?.length === 1 ? ids[0] : null;
}

/**
 * A condition on the groups the recipients were selected in.
 */
function getGroupCondition(email: EmailPreview, path: string[]): { $in: string[] } | null {
    const ids = email.recipientFilter.filters.flatMap(({ filter }) => findRequiredIds(filter, path) ?? []);
    return ids.length ? { $in: Formatter.uniqueArray(ids) } : null;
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
 * Who an email goes to, with the filters they were selected with as read-only pills.
 * The stored filters of an email do not change: the filters of their tables are chosen once.
 */
export function useEmailRecipientSelections(email: () => EmailPreview): { selections: ComputedRef<EmailRecipientSelection[]>; loading: ComputedRef<boolean> } {
    const objects = useRecipientFilterObjects(email);
    const builders = email().recipientFilter.filters.map((_, index) => useRecipientFilterBuilder(() => email().recipientFilter.filters[index]));

    // Members can be selected by the organizations they have a responsibility in
    const organizationBuilders = useGetOrganizationUIFilterBuilders();

    const selections = computed(() => {
        const context: RecipientConditionContext = {
            objects,
            organizationId: email().organizationId,
            isOtherOrganization: objects.isOtherOrganization.value,
            organizationBuilder: organizationBuilders.getOrganizationUIFilterBuilders()[0],
        };
        const subfilters = email().recipientFilter.filters.map((subfilter, index) => ({ subfilter, builder: builders[index]?.value ?? null }));
        return getEmailRecipientSelections(subfilters, context);
    });
    return { selections, loading: objects.loading };
}
