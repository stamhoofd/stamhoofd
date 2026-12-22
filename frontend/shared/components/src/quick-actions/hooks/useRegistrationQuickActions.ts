import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { MemberManager } from '@stamhoofd/frontend-application/MemberManager';
import { useMemberManager } from '@stamhoofd/frontend-application/MemberManager';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { Group, MemberRegistrationInvitation, Organization, PlatformFamily, PlatformMember, StamhoofdFilter } from '@stamhoofd/structures';
import { Event, getActivePeriodIds, GroupStatus, GroupType, JudicialRecordStatus, LimitedFilteredRequest, PaginatedResponseDecoder, PayableBalanceCollection, SortItemDirection, WebshopStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, onActivated, onMounted, ref } from 'vue';
import { ErrorBox } from '../../errors/ErrorBox';
import { useErrors } from '../../errors/useErrors';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { useContext } from '#hooks/useContext.ts';
import { useUser } from '#hooks/useUser.ts';
import { useChooseGroupForMember } from '#members/checkout/useCheckoutRegisterItem.ts';
import { useEditMember } from '#members/hooks/useEditMember.ts';
import { MemberStepManager } from '../../members/classes/MemberStepManager';
import { getAllMemberSteps } from '#members/classes/steps/getAllMemberSteps.ts';
import { useNavigationActions } from '../../types/NavigationActions';
import type { QuickAction, QuickActions } from '../classes/QuickActions';

import { ComponentWithProperties, NavigationController, useNavigate, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import calendarSvg from '@stamhoofd/assets/images/illustrations/calendar.svg';
import cartSvg from '@stamhoofd/assets/images/illustrations/cart.svg';
import emailWarningSvg from '@stamhoofd/assets/images/illustrations/email-warning.svg';
import missingDataSvg from '@stamhoofd/assets/images/illustrations/missing-data.svg';
import outstandingAmountSvg from '@stamhoofd/assets/images/illustrations/outstanding-amount.svg';
import privacyPolicySvg from '@stamhoofd/assets/images/illustrations/privacy-policy.svg';

import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { useOrganization } from '../../hooks/useOrganization.js';
import { usePlatform } from '../../hooks/usePlatform.js';
import { getGroupIconImage } from '../../thumbnails/groupSquarePhoto.js';
import { useVisibilityChange } from '../../hooks/useVisibilityChange.js';
import RegistrationInvitationThumbnail from '#thumbnails/RegistrationInvitationThumbnail.vue';

export function useRegistrationQuickActions(): QuickActions {
    const memberManager = useMemberManager();
    const checkout = computed(() => memberManager.family.checkout);
    const context = useContext();
    const navigate = useNavigationActions();
    const user = useUser();
    const editMember = useEditMember();
    const owner = useRequestOwner();
    const errors = useErrors();
    const $navigate = useNavigate();
    const show = useShow();
    const chooseGroupForMember = useChooseGroupForMember();
    const platform = usePlatform();
    const organization = useOrganization();

    async function openCart() {
        await GlobalEventBus.sendEvent('selectTabById', 'cart');
    }

    async function fillInMemberMissingData(member: PlatformMember) {
        const steps = getAllMemberSteps(member, null, { outdatedTime: null });
        const manager = new MemberStepManager(context.value, member, steps, async (navigate) => {
            await navigate.dismiss({ force: true });
        }, { action: 'present', modalDisplayStyle: 'popup' });

        await manager.saveHandler(null, navigate);
    }

    async function checkAllMemberData(member: PlatformMember) {
        await editMember(member, { title: $t('%uC') });
    }

    const activeMembers = computed(() => memberManager.family.members.filter(m => m.filterRegistrations({ currentPeriod: true, types: [GroupType.Membership] }).length > 0));

    const membersWithMissingData = computed(() => activeMembers.value.flatMap((member) => {
        const steps = getAllMemberSteps(member, null, { outdatedTime: null });
        const manager = new MemberStepManager(context.value, member, steps, () => {});
        const activeSteps = steps.filter(s => s.isEnabled(manager));

        if (activeSteps.length > 0) {
            return [
                {
                    member,
                    steps: Formatter.joinLast(activeSteps.map(s => s.getName(manager)), ', ', ' en '),
                },
            ];
        }

        return [];
    }));

    /**
     * The members of this family that have to have an extract from the judicial record checked. The
     * same question the dashboard answers in their member detail, asked here for the family: a
     * responsibility they hold asks for an extract, and they are old enough for it to be required.
     */
    const membersNeedingJudicialRecord = computed(() => {
        return activeMembers.value.filter((member) => {
            if (!member.asksForJudicialRecord(organization.value)) {
                return false;
            }

            // A temporary rejection asks the member for another extract, so the action stays until they deliver one
            return member.judicialRecord.status === JudicialRecordStatus.Required
                || member.judicialRecord.status === JudicialRecordStatus.TemporarilyRejected;
        });
    });

    const membersWithoutMissingData = computed(() => activeMembers.value.filter((member) => {
        return !membersWithMissingData.value.find(m => m.member.id === member.id);
    }));

    const membersWithMissingEmail = computed(() => {
        return membersWithoutMissingData.value.filter((member) => {
            return !member.patchedMember.details.hasEmail(user.value?.email ?? '');
        });
    });

    // Load outstanding amount
    console.log('Load outstanding balance setup');
    const outstandingBalance = ref(null) as Ref<PayableBalanceCollection | null>;
    let lastLoadedBalance = new Date(0);

    // Fetch balance
    async function updateBalance() {
        if (lastLoadedBalance.getTime() > new Date().getTime() - 5 * 60 * 1000) {
            return;
        }
        lastLoadedBalance = new Date();
        try {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/user/payable-balance',
                decoder: PayableBalanceCollection as Decoder<PayableBalanceCollection>,
                shouldRetry: true,
                owner,
                timeout: 5 * 60 * 1000,
            });

            outstandingBalance.value = response.data;
        } catch (e) {
            errors.errorBox = new ErrorBox(e);
        }
    }

    const featuredEvents: Ref<Event[] | null> = ref(null);

    async function fetchFeaturedEvents() {
        featuredEvents.value = await getFeaturedEventsForFamily({ context: context.value, family: memberManager.family, owner });
    }

    onMounted(() => {
        updateBalance().catch(reportCaughtException('browser.components.use_registration_quick_actions'));
        fetchFeaturedEvents().catch(reportCaughtException('browser.components.use_registration_quick_actions'));
    });

    onActivated(() => {
        updateBalance().catch(reportCaughtException('browser.components.use_registration_quick_actions'));
    });

    useVisibilityChange(() => {
        updateBalance().catch(reportCaughtException('browser.components.use_registration_quick_actions'));
    });

    return {
        actions: computed(() => {
            const arr: QuickAction[] = [];
            if (!checkout.value.cart.isEmpty) {
                arr.push({
                    illustration: cartSvg,
                    title: $t('%hv'),
                    description: checkout.value.cart.price > 0 ? $t('%hw') : $t('%hx'),
                    action: openCart,
                });
            }

            for (const organizationStatus of outstandingBalance.value?.organizations || []) {
                const open = organizationStatus.amountOpen;
                if (open <= 0) {
                    continue;
                }

                arr.push({
                    illustration: outstandingAmountSvg,
                    title: $t('%hy') + ' ' + organizationStatus.organization.name,
                    description: $t('%hz') + ' ' + Formatter.price(open) + ' ' + $t('%i0') + ' ' + organizationStatus.organization.name + '',
                    rightText: Formatter.price(open),
                    rightTextClass: 'style-price',
                    action: async () => {
                        await $navigate('payments');
                    },
                });
            }

            for (const member of membersNeedingJudicialRecord.value) {
                arr.push({
                    illustration: privacyPolicySvg,
                    prefix: $t('%aAP'),
                    title: $t('%aE5', { member: member.patchedMember.firstName }),
                    // A member who is renewing is told why, because the general rule reads as a first request
                    // and leaves them wondering what happened to the extract they already delivered. A reviewer
                    // who refused the previous one wrote down what is wrong with it, which outranks both.
                    description: (member.judicialRecord.status === JudicialRecordStatus.TemporarilyRejected && member.patchedMember.judicialRecord?.comment
                        ? $t('Het vorige uittreksel kon niet goedgekeurd worden: {comment}', { comment: member.patchedMember.judicialRecord.comment })
                        : null)
                        ?? (member.judicialRecord.status === JudicialRecordStatus.Required && member.patchedMember.judicialRecord
                            ? member.judicialRecord.description
                            : null)
                        ?? $t('%aCc'),
                    // Through the route, like the payments action above, so the flow has the same
                    // url here as it does when a member arrives on it from an e-mail
                    action: () => $navigate('judicialRecord', { params: { id: member.id } }),
                });
            }

            for (const member of membersWithMissingData.value) {
                arr.push({
                    illustration: missingDataSvg,
                    title: $t('%14A', { member: member.member.patchedMember.firstName }),
                    description: $t('%14B', { member: member.member.patchedMember.firstName }),
                    action: () => fillInMemberMissingData(member.member),
                });
            }

            for (const member of membersWithMissingEmail.value) {
                // Het e-mailadres van dit account is niet toegevoegd bij
                arr.push({
                    illustration: emailWarningSvg,
                    title: $t('%14C', { member: member.patchedMember.firstName }),
                    description: $t('%14I', {
                        email: user.value?.email ?? '',
                        member: member.patchedMember.details.firstName,
                    }),
                    action: () => checkAllMemberData(member),
                });
            }

            for (const member of memberManager.family.members) {
                const invitationData: { invitation: MemberRegistrationInvitation; group: Group; organization: Organization }[] = member.member.registrationInvitations
                    .filter(i => i.group.type === GroupType.Membership)
                    .sort((a, b) => a.group.name.toString().localeCompare(b.group.name.toString()))
                    .flatMap((invitation) => {
                        const organization = memberManager.family.getOrganization(invitation.organizationId);
                        if (!organization) {
                            return [];
                        }

                        const group = organization.period.groups.find(g => g.id === invitation.group.id);
                        if (!group) {
                            return [];
                        }

                        return [{
                            invitation,
                            group,
                            organization,
                        }];
                    })
                    .filter(({ group, organization }) => {
                        return member.canRegister(group, organization);
                    });

                if (invitationData.length === 0) {
                    continue;
                }

                const groupsText = Formatter.joinLast(invitationData.map(i => i.invitation.group.name.toString()), ', ', ' ' + $t('%M1') + ' ');

                const invitationDataForIcon = invitationData.find(({ group }) => getGroupIconImage(group, platform.value) !== null) ?? invitationData[0];

                if (!invitationDataForIcon) {
                    continue;
                }

                arr.push({
                    leftComponent: RegistrationInvitationThumbnail,
                    leftProps: {
                        group: invitationDataForIcon.group,
                        organization: invitationDataForIcon.organization,
                    },
                    prefix: $t('%1S3'),
                    title: $t('%1UP', { firstName: member.member.firstName, groups: groupsText }),
                    description: $t('%1T4', { firstName: member.member.firstName, groups: groupsText }),
                    action: () => {
                        chooseGroupForMember({ member, defaultOrganization: invitationDataForIcon.organization, displayOptions: { action: 'present', modalDisplayStyle: 'popup' } }).catch(reportCaughtException('browser.components.use_registration_quick_actions'));
                    },
                });
            }

            if (featuredEvents.value) {
                const maxSuggestions = 3 - arr.length;
                let suggestionCount = 0;

                // first get the events where members are invited for
                const { invited, notInvited } = getEventsWhereInvited({ events: featuredEvents.value, memberManager });

                // first create actions for events where members are invited
                for (const event of invited) {
                    if (!event.group) {
                        // should not happen
                        continue;
                    }

                    if (!canRegisterForEvent({ event, memberManager })) {
                        continue;
                    }

                    const description = Formatter.capitalizeFirstLetter(Formatter.dateRange(event.startDate, event.endDate));
                    suggestionCount += 1;
                    arr.push({
                        leftComponent: RegistrationInvitationThumbnail,
                        leftProps: { event, group: event.group },
                        prefix: $t('%1S3'),
                        title: $t('%1Mp', { event: event.name }),
                        description,
                        action: () => openEvent({ event, show }),
                    });
                }

                // add extra actions for left over events if limit is not reached
                for (const event of notInvited) {
                    if (suggestionCount >= maxSuggestions) {
                        break;
                    }

                    if (!canRegisterForEvent({ event, memberManager })) {
                        continue;
                    }

                    suggestionCount += 1;
                    const coverPhoto = event.meta.coverPhoto;
                    arr.push({
                        ...(coverPhoto
                            ? { leftComponent: STThumbnail, leftProps: { src: coverPhoto.getPathForSize(36, 36), icon: 'calendar', radius: 'fixed', size: 'large' } }
                            : { illustration: calendarSvg }),
                        prefix: $t('%1SL'),
                        title: event.webshopId ? event.name : $t('%1Mp', { event: event.name }),
                        description: Formatter.capitalizeFirstLetter(Formatter.dateRange(event.startDate, event.endDate)),
                        action: () => openEvent({ event, show }),
                    });
                }
            }

            return arr;
        }),
        loading: computed(() => {
            return outstandingBalance.value === null || featuredEvents.value === null;
        }),
        errorBox: computed(() => {
            return errors.errorBox;
        }),
    };
}

function getEventsWhereInvited({ events, memberManager }: { events: Event[]; memberManager: MemberManager }): { notInvited: Event[]; invited: Event[] } {
    const groupInvites = new Set(memberManager.family.members.flatMap(m => m.member.registrationInvitations.map(r => r.group.id)));

    const invited: Event[] = [];
    const notInvited: Event[] = [];

    for (const event of events) {
        if (event.group && groupInvites.has(event.group.id)) {
            invited.push(event);
        } else {
            notInvited.push(event);
        }
    }

    return {
        invited,
        notInvited,
    };
}

function openEvent({ event, show }: { event: Event; show: ReturnType<typeof useShow> }) {
    const component = new ComponentWithProperties(NavigationController, {
        root: AsyncComponent(() => import('#events/EventView.vue'), {
            event,
        }),
    });

    show({
        components: [component],
    }).catch(reportCaughtException('browser.navigation.show'));
}

function canRegisterForEvent({ event, memberManager }: { event: Event; memberManager: MemberManager }): boolean {
    const group = event.group;

    if (group) {
        /**
         * check if at least 1 member can register for this group, because:
         * - the query does cannot check all cases
         * - the suggestion should disappear after registering
         */
        const organization = memberManager.family.getOrganization(group.organizationId);
        if (!organization) {
            console.error(`Could not find organization with id ${group.organizationId} for group with id ${group.id}`);
            return false;
        }
        const canSomeMemberRegister = memberManager.family.members.some((member) => {
            if (member.canRegister(group, organization) || member.canRegisterForWaitingList(group, organization)) {
                return true;
            }

            return false;
        });

        if (!canSomeMemberRegister) {
            return false;
        }
    } else if (!event.webshopId) {
        // event should have webshop or group
        return false;
    }

    return true;
}

export async function getFeaturedEventsForFamily({ context, family, owner }: { context: SessionContext; family: PlatformFamily; owner?: object }) {
    if (family.members.length === 0) {
        return [];
    }

    if (context.organization && !context.organization.hasFutureEvents) {
        return [];
    }

    function createFilter(family: PlatformFamily): StamhoofdFilter | null {
        // filter on groups that can register for this event
        const groupIds = new Set<string>();
        const defaultGroupIds = new Set<string>();
        const organizationIds = new Set<string>();
        const ages = new Set<number>();
        // filter on the group that is linked to this event
        const eventGroupIds = new Set<string>();
        const periodIds = new Set(getActivePeriodIds(null, null, family.platform));
        for (const org of family.organizations) {
            const ids = getActivePeriodIds(null, org);
            for (const id of ids) {
                periodIds.add(id);
            }
        }
        const periodIdsArray = [...periodIds];

        for (const member of family.members) {
            for (const group of member.filterGroups({ types: [GroupType.Membership], periodIds: periodIdsArray, includePending: true })) {
                groupIds.add(group.id);
                if (group.defaultAgeGroupId) {
                    defaultGroupIds.add(group.defaultAgeGroupId);
                }
                organizationIds.add(group.organizationId);

                if (member.patchedMember.details.age) {
                    const d = member.patchedMember.details.trackedAgeForYear(new Date().getFullYear());
                    if (d !== null) {
                        ages.add(d);
                    }

                    const d2 = member.patchedMember.details.trackedAgeForYear(new Date(Date.now() + 1000 * 60 * 60 * 24 * 31 * 6).getFullYear());
                    if (d2 !== null) {
                        ages.add(d2);
                    }
                }
            }

            // also add the events this member is invited for
            for (const invitation of member.member.registrationInvitations) {
                if (invitation.group.type !== GroupType.EventRegistration) {
                    continue;
                }

                eventGroupIds.add(invitation.group.id);
                organizationIds.add(invitation.organizationId);
            }
        }

        // for userMode organization if no registrations
        if (organizationIds.size === 0) {
            for (const organization of family.organizations) {
                organizationIds.add(organization.id);
            }
        }

        let ageFilter: StamhoofdFilter | null = null;

        if (ages.size > 0) {
            ageFilter = {
                $or: [...ages].sort().map(age => ({
                    $and: [
                        {
                            $or: [
                                { minAge: { $lte: age } },
                            ],
                        },
                        {
                            $or: [
                                { maxAge: null },
                                { maxAge: { $gte: age } },
                            ],
                        },
                    ],
                })),
            };
        }

        let eventGroupsFilter: StamhoofdFilter | null = null;
        if (eventGroupIds.size > 0) {
            eventGroupsFilter = {
                groupId: {
                    $in: [...eventGroupIds],
                },
            };
        }

        const uniqueOrganizationIds = [...organizationIds];
        if (uniqueOrganizationIds.length === 0) {
            // should not happen
            console.error('Cannot create filter to get suggested activities because no organizations are found.');
            return null;
        }

        // cannot use $now because this is a json property and not a column
        const currentTime = (new Date()).getTime();

        // max 1 year into the future
        const maxStartDate = new Date(currentTime);
        maxStartDate.setFullYear(maxStartDate.getFullYear() + 1);

        const organizationFilter: StamhoofdFilter = {
            organizationId: {
                $in: uniqueOrganizationIds,
            },
        };

        const filter: StamhoofdFilter = [
            // national activities have no organizationId, so include the events members are invited for separately
            eventGroupsFilter ? { $or: [organizationFilter, eventGroupsFilter] } : organizationFilter,
            {
                // with group or webshop
                '$or': [
                    {
                    // this filter will probably filter away most results fastest
                        groupId: {
                            $neq: null,
                            // filter on open groups later (is more expensive)
                        },
                    },
                    {
                        webshopId: {
                            $neq: null,
                            // filter on open webshops later (is more expensive)
                        },
                    },
                ],
                // in future
                'startDate': {
                    $gt: { $: '$now' },
                    $lte: maxStartDate,
                },
                // visible
                'meta.visible': true,
            },
            {
                $or: [
                    {
                        $and: [
                            {
                                groupIds: {
                                    $in: [null, ...groupIds.values()],
                                },
                                defaultAgeGroupIds: {
                                    $in: [null, ...defaultGroupIds.values()],
                                },
                            },
                            ...(ageFilter ? [ageFilter] : []),
                        ],
                    },
                    ...eventGroupsFilter ? [eventGroupsFilter] : [],
                ],
            },
            {
            // add this filter last because it is more expensive (exists filter)
                $or: [
                    {
                    // this means groupId is not null (see previous filter)
                        webshopId: {
                            $eq: null,
                        },
                    }, {
                        webshop: {
                            status: WebshopStatus.Open,
                            $and: [
                                {
                                    $or: [
                                        { openAt: null },
                                        { openAt: { $lte: currentTime } },
                                    ],
                                },
                                {
                                    $or: [
                                        { availableUntil: null },
                                        { availableUntil: { $gt: currentTime } },
                                    ],
                                },
                            ],

                        },

                    },
                ],
            },
            {
                $or: [
                    {
                    // this means webshopId is not null (see previous filter)
                        groupId: {
                            $eq: null,
                        },
                    },
                    // or invited for the group
                    ...eventGroupsFilter ? [eventGroupsFilter] : [],
                    {
                        group: [
                            {
                                status: GroupStatus.Open,
                            },
                            {
                                $or: [
                                    { registrationStartDate: null },
                                    { registrationStartDate: { $lte: currentTime } },
                                    { preRegistrationsDate: { $lte: currentTime } },
                                ],
                            },
                            {
                                $or: [
                                    { registrationEndDate: null },
                                    { registrationEndDate: { $gt: currentTime } },
                                ],
                            },
                        ],
                    },
                ],
            },
        ];

        return filter;
    }

    const filter = createFilter(family);
    if (filter === null) {
        return [];
    }

    const query = new LimitedFilteredRequest({
        filter,
        limit: 5,
        sort: [
            { key: 'startDate', order: SortItemDirection.ASC },
            { key: 'id', order: SortItemDirection.ASC },
        ],
    });

    try {
        const response = await context.authenticatedServer.request({
            method: 'GET',
            path: '/events',
            decoder: new PaginatedResponseDecoder(new ArrayDecoder(Event as Decoder<Event>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
            query,
            shouldRetry: false,
            owner,
            timeout: 30 * 1000,
        });

        return response.data.results;
    } catch (e) {
        console.error('Failed to fetch suggested activities, filter: ', JSON.stringify(filter));
        reportBrowserException('browser.components.use_registration_quick_actions', e);
        console.error(e);
    }

    return [];
}
