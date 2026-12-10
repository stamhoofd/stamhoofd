import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { useContext } from '../useContext';
import { useRequiredOrganization } from '../useOrganization';
import type { Organization } from '@stamhoofd/structures';
import { LimitedFilteredRequest, OrganizationRegistrationPeriod, PaginatedResponseDecoder, RegistrationPeriodList, SortItemDirection } from '@stamhoofd/structures';
import { Sorter } from '@stamhoofd/utility';
import { useFetchRegistrationPeriods } from './useFetchRegistrationPeriods';
import { useRequestOwner } from './useRequestOwner';
import { computed, reactive, ref, toRaw, watch } from 'vue';
import type { Ref } from 'vue';

const periodsCache = new Map<string, RegistrationPeriodList>();
// Detect a global edit when a view reopens with a previously loaded organization list.
const sessionPeriodRevisions = new WeakMap<RegistrationPeriodList, number>();
let periodRevision = 0;

export function clearOrganizationPeriodsCache(organization?: Organization | null) {
    periodsCache.clear();
    periodRevision++;
    if (organization) {
        organization.periods = undefined;
    }
    void GlobalEventBus.sendEvent('organization-periods-invalidated', undefined);
}

/** Load the current session's periods into the organization cache used by the views. */
export function useOrganizationRegistrationPeriods({ shouldRetry }: { shouldRetry: boolean }) {
    const organization = useRequiredOrganization();
    const fetchPeriods = useFetchOrganizationRegistrationPeriods({ sessionBound: true });
    const owner = useRequestOwner();
    const revision = ref(0);

    GlobalEventBus.addListener(owner, 'organization-periods-invalidated', (organizationId?: string) => {
        const target = organization.value;
        if (target && (organizationId === undefined || organizationId === target.id)) {
            target.periods = undefined;
            revision.value++;
        }
    });

    watch([organization, () => organization.value?.periods, revision], async ([target, cached, requestRevision], _, onCleanup) => {
        if (!target) {
            return;
        }
        if (cached) {
            const storedRevision = sessionPeriodRevisions.get(toRaw(cached)) ?? periodRevision;
            if (storedRevision === periodRevision) {
                sessionPeriodRevisions.set(toRaw(cached), storedRevision);
            } else {
                target.periods = undefined;
            }
            return;
        }

        let active = true;
        onCleanup(() => { active = false; });
        try {
            const periods = await fetchPeriods({ shouldRetry });
            if (active && revision.value === requestRevision && organization.value === target && !target.periods) {
                sessionPeriodRevisions.set(toRaw(periods), periodRevision);
                target.periods = periods;
            }
        } catch (error) {
            console.error(error);
        }
    }, { immediate: true });

    return computed(() => organization.value?.periods);
}

export function useFetchOrganizationRegistrationPeriods({ organization, sessionBound = false }: { organization?: Ref<Organization>; sessionBound?: boolean } = {}) {
    const context = useContext();
    const owner = useRequestOwner();
    const fetchPeriods = useFetchRegistrationPeriods({ organization, sessionBound });
    organization = organization ?? useRequiredOrganization();

    return async function ({ shouldRetry, force }: { shouldRetry?: boolean; force?: boolean }) {
        const cache = sessionBound ? undefined : periodsCache.get(organization.value.id);
        if (!force && cache) {
            return cache;
        }

        const sessionServer = sessionBound ? context.value.authenticatedServer : undefined;
        // Request data
        const periods = await fetchPeriods({ shouldRetry });

        let organizationPeriods: OrganizationRegistrationPeriod[] = [];

        if (periods.length !== 0) {
            const response = await (sessionServer ?? context.value.getAuthenticatedServerForOrganization(organization.value.id)).request({
                method: 'GET',
                path: '/organization/registration-periods',
                query: new LimitedFilteredRequest({
                    filter: {
                        periodId: {
                            $in: periods.map(p => p.id),
                        },
                    },
                    limit: 20,
                    sort: [
                        {
                            key: 'id',
                            order: SortItemDirection.ASC,
                        },
                    ],
                }),
                decoder: new PaginatedResponseDecoder(
                    new ArrayDecoder(OrganizationRegistrationPeriod as Decoder<OrganizationRegistrationPeriod>),
                    LimitedFilteredRequest,
                ),
                owner,
                shouldRetry,
            });
            organizationPeriods = response.data.results;

            if (!sessionBound) {
                for (const period of organizationPeriods) {
                    if (period.id === organization.value.period.id) {
                        organization.value.period.deepSet(period);
                    }
                }
            }
        }

        organizationPeriods.sort((a, b) => Sorter.byDateValue(a.period.startDate, b.period.startDate));

        const list = RegistrationPeriodList.create({
            organizationPeriods: organizationPeriods,
            periods: periods,
        });

        if (sessionBound) {
            return list;
        }

        if (!cache) {
            // Using 'reactive' is required when the periods are not immediately used in vue and not made reactive automatically
            // it prevents issues where computed properties won't update because they are not using the reactive version of an organization period
            periodsCache.set(organization.value.id, reactive(list) as unknown as RegistrationPeriodList);
        } else {
            cache.deepSet(list);
        }

        return list;
    };
}
