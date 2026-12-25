<template>
    <article class="container">
        <hr>
        <h2 class="style-with-button">
            <button v-long-press="(e: any) => switchCycle(e)" type="button" class="button" @click.prevent="switchCycle" @contextmenu.prevent="switchCycle">
                {{ visibleRegistrationsTitle }}
                <span class="icon arrow-down-small" />
            </button>
            <div>
                <button v-if="hasWrite" v-long-press="(e: any) => addRegistration()" type="button" class="button icon add gray" @click.prevent="addRegistration" @contextmenu.prevent="addRegistration" />
            </div>
        </h2>

        <button v-if="!member.family.checkout.cart.isEmpty && app === 'registration'" class="info-box selectable icon" type="button" @click="openCart">
            <span>{{ $t('%fw') }}</span>
            <span class="button icon arrow-right-small" />
        </button>
        <template v-else>
            <p v-if="visibleRegistrations.length === 0 && period.id === defaultPeriod.id" class="info-box">
                {{ $t('%fx', {member: member.patchedMember.firstName}) }}
            </p>
            <p v-else-if="visibleRegistrations.length === 0" class="info-box">
                {{ $t('%fy', {member: member.patchedMember.firstName}) }}
            </p>
        </template>

        <STList v-if="hasWrite && app !== 'registration'">
            <ViewMemberRegistrationRow v-for="registration in visibleRegistrations" :key="registration.id" :member="member" :registration="registration" @edit="(e: any) => editRegistration(registration, e)" />
            <ViewMemberInvitationRow v-for="invitation in filteredInvitations" :key="invitation.id" :member="member" :invitation="invitation" @edit="(e: any) => editInvitation(invitation, e)" />
        </STList>
        <STList v-else>
            <ViewMemberRegistrationRow v-for="registration in visibleRegistrations" :key="registration.id" :member="member" :registration="registration" />
            <ViewMemberInvitationRow v-for="invitation in filteredInvitations" :key="invitation.id" :member="member" :invitation="invitation" />
        </STList>

        <footer v-if="hasDeleted && !showDeleted" class="style-button-bar">
            <button class="button text" type="button" @click="showDeleted = true;">
                {{ $t('%fz') }}
            </button>
        </footer>
    </article>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '#errors/reportCaughtException';
import { useAuth } from '#hooks/useAuth.ts';
import { useContext } from '#hooks/useContext.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import type { TableActionSelection } from '#tables/classes/TableAction.ts';
import { ComponentWithProperties, useDismiss, usePresent } from '@stamhoofd/browser-navigation';
import { useFetchOrganizationRegistrationPeriods } from '#hooks/networking/useFetchOrganizationRegistrationPeriods';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { MemberRegistrationInvitation, PlatformMember, Registration, RegistrationPeriod } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { InvitationMemberData, LimitedFilteredRequest, RegistrationInvitation } from '@stamhoofd/structures';
import { Sorter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref } from 'vue';
import { useAppContext } from '../../../context/appContext';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { useMembersObjectFetcher } from '../../../fetchers/useMembersObjectFetcher';
import { useRegistrationInvitationsObjectFetcher } from '../../../fetchers/useRegistrationInvitationsObjectFetcher';
import { ContextMenu, ContextMenuItem } from '../../../overlays/ContextMenu';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { getDeleteInvitationAction } from '../../../registrations/classes/RegistrationInvitationActionBuilder';

import { useChooseGroupForMember } from '#members/checkout/useCheckoutRegisterItem.ts';
import { useFetchAllRegistrationPeriods, useFetchRegistrationPeriods } from '#hooks/networking/useFetchRegistrationPeriods';
import TableActionsContextMenu from '../../../tables/TableActionsContextMenu.vue';
import { useRegistrationsActionBuilder } from '../../classes/RegistrationsActionBuilder';
import ViewMemberInvitationRow from './ViewMemberInvitationRow.vue';
import ViewMemberRegistrationRow from './ViewMemberRegistrationRow.vue';

const props = defineProps<{
    member: PlatformMember;
}>();

const visibleRegistrationsTitle = computed(() => {
    return period.value.name;
});

const auth = useAuth();
const present = usePresent();
const organization = useOrganization();
const memberOrganization = computed(() => {
    if (props.member.patchedMember.organizationId) {
        return organization.value ?? props.member.family.getOrganization(props.member.patchedMember.organizationId) ?? props.member.filterOrganizations({})[0] ?? null;
    }
    return organization.value ?? props.member.filterOrganizations({})[0] ?? null;
});
const fetchOrganizationPeriods = useFetchOrganizationRegistrationPeriods({ organization: memberOrganization });
const platform = usePlatform();
const context = useContext();

// If the organization of this member already moved to the next period, select it by default
const defaultPeriod = organization.value?.period?.period ?? props.member.filterOrganizations({ currentPeriod: true })[0]?.period?.period ?? props.member.filterOrganizations({})[0]?.period?.period ?? platform.value.period;
const period = ref(defaultPeriod) as Ref<RegistrationPeriod>;

const owner = useRequestOwner();
const showDeleted = ref(false);
const app = useAppContext();
const hasDeleted = computed(() => {
    return filteredRegistrations.value.some(r => r.deactivatedAt);
});
const dismiss = useDismiss();

const fetchAllPeriods = useFetchAllRegistrationPeriods();
fetchAllPeriods({ shouldRetry: true }).catch(reportCaughtException('browser.components.view_member_registrations_box'));

const hasWrite = computed(() => {
    return !period.value.locked && auth.canAccessPlatformMember(props.member, PermissionLevel.Write);
});

const filteredRegistrations = computed(() => {
    return props.member.patchedMember.registrations.filter((r) => {
        if (!auth.hasSomePlatformAccess() && organization.value && r.organizationId !== organization.value.id && r.payingOrganizationId !== organization.value.id) {
            return false;
        }
        if (r.group.periodId !== period.value.id) {
            return false;
        }
        return true;
    }).sort((a, b) =>
        Sorter.stack(
            Sorter.byDateValue(a.deactivatedAt ?? new Date(2034522839 * 1000), b.deactivatedAt ?? new Date(2034522839 * 1000)),
            Sorter.byDateValue(b.registeredAt ?? b.createdAt, a.registeredAt ?? a.createdAt),

        ),
    );
});
const visibleRegistrations = computed(() => {
    if (!showDeleted.value) {
        return filteredRegistrations.value.filter(r => !r.deactivatedAt);
    }
    return filteredRegistrations.value;
});

const filteredInvitations = computed(() => {
    return props.member.member.registrationInvitations.filter((i) => {
        if (i.group.periodId !== period.value.id) {
            return false;
        }
        if (!auth.hasSomePlatformAccess() && organization.value && organization.value.id !== i.organizationId) {
            return false;
        }
        return true;
    });
});

const chooseGroupForMember = useChooseGroupForMember();

async function addRegistration() {
    await chooseGroupForMember({
        member: props.member,
        displayOptions: app === 'registration' ? { action: 'show' } : { action: 'present', modalDisplayStyle: 'popup' },
    });
}

async function openCart() {
    await dismiss({ force: true });
    await GlobalEventBus.sendEvent('selectTabById', 'cart');
}

const buildActions = useRegistrationsActionBuilder();
const objectFetcher = useMembersObjectFetcher();

async function editRegistration(registration: Registration, event: MouseEvent) {
    const builder = buildActions({
        registration,
        member: props.member,
    });

    const el = event.currentTarget! as HTMLElement;
    const bounds = el.getBoundingClientRect();

    const periods = await fetchOrganizationPeriods({ shouldRetry: true }).catch(reportCaughtException('browser.components.view_member_registrations_box'));
    const selectedOrganizationRegistrationPeriod = periods ? periods.organizationPeriods.find(p => p.period.id === registration.group.periodId) : undefined;
    const actions = await builder.getActions({ selectedOrganizationRegistrationPeriod });

    if (actions.filter(a => a.enabled()).length === 0) {
        Toast.warning($t('%10J')).show();
        return;
    }

    const selection: TableActionSelection<PlatformMember> = {
        filter: new LimitedFilteredRequest({
            filter: {
                id: props.member.id,
            },
            limit: 2,
        }),
        fetcher: objectFetcher, // todo
        markedRows: new Map([[props.member.id, props.member]]),
        markedRowsAreSelected: true,
    };

    const displayedComponent = new ComponentWithProperties(TableActionsContextMenu, {
        x: bounds.right,
        y: bounds.bottom,
        xPlacement: 'left',
        yPlacement: 'bottom',
        anchor: el,
        actions,
        selection,
    });
    await present(displayedComponent.setDisplayStyle('overlay'));
}

async function editInvitation(memberRegistrationInvitation: MemberRegistrationInvitation, event: MouseEvent) {
    const member = props.member.member;

    // create registration invitation
    const invitation = RegistrationInvitation.create({
        ...memberRegistrationInvitation,
        member: InvitationMemberData.create({
            id: member.id,
            firstName: member.firstName,
            lastName: member.lastName,
            birthDay: member.details.birthDay,
        }),
    });

    const el = event.currentTarget! as HTMLElement;
    const bounds = el.getBoundingClientRect();

    const actions = [
        getDeleteInvitationAction({
            organizationId: invitation.organizationId,
            context: context.value,
            owner,
            eventOrigin: undefined,
            afterDelete: () => {
                // delete invitation from member
                const indexOfInvitation = props.member.member.registrationInvitations.findIndex(i => i.id === invitation.id);
                if (indexOfInvitation !== -1) {
                    props.member.member.registrationInvitations.splice(indexOfInvitation, 1);
                }
            },
        }),
    ];

    const invitationsObjectFetcher = useRegistrationInvitationsObjectFetcher();

    const selection: TableActionSelection<RegistrationInvitation> = {
        filter: new LimitedFilteredRequest({
            filter: {
                id: invitation.id,
            },
            limit: 1,
        }),
        fetcher: invitationsObjectFetcher,
        markedRows: new Map([[invitation.id, invitation]]),
        markedRowsAreSelected: true,
    };

    const displayedComponent = new ComponentWithProperties(TableActionsContextMenu, {
        x: bounds.right,
        y: bounds.bottom,
        xPlacement: 'left',
        yPlacement: 'bottom',
        anchor: el,
        actions,
        selection,
    });
    await present(displayedComponent.setDisplayStyle('overlay'));
}
const fetchPeriods = useFetchRegistrationPeriods({ organization: memberOrganization });

async function switchCycle(event: MouseEvent) {
    // Capture button before doing async work
    const button = event.currentTarget as HTMLElement;
    try {
        const periods = await fetchPeriods({ shouldRetry: false });
        const menu = new ContextMenu([
            (periods ?? []).slice(0, 5).map((p) => {
                return new ContextMenuItem({
                    name: p.name,
                    selected: p.id === period.value.id,
                    action: () => {
                        period.value = p;
                        return true;
                    },
                });
            }),
        ]);
        await menu.show({ button, yOffset: -10 });
    } catch (e) {
        Toast.fromError(e).show();
    }
}

</script>
