<template>
    <div class="st-view member-segmented-view">
        <STNavigationBar :title="member.member.details.name">
            <template #right>
                <button v-if="showBackForward" type="button" class="button icon arrow-up" :disabled="!hasPrevious" v-tooltip="$t('%dv')" @click="goBack" />
                <button v-if="showBackForward" type="button" class="button icon arrow-down" :disabled="!hasNext" v-tooltip="$t('%dw')" @click="goForward" />
                <button v-if="hasWrite" v-tooltip="$t('%XO')" class="button icon edit" type="button" :aria-label="$t('%XO')" data-testid="edit-member-button" @click="editThisMember" />
                <button v-long-press="(e: any) => showContextMenu(e)" v-tooltip="$t('%GZ')" class="button icon more" type="button" :aria-label="$t('%GZ')" @click.prevent="showContextMenu" @contextmenu.prevent="showContextMenu" />
            </template>
        </STNavigationBar>

        <main>
            <h1 class="style-navigation-title with-icons">
                <span v-if="showProfilePictures" class="block-icon">
                    <MemberProfilePicture :member="member" :editable="hasWrite" />
                </span>
                <span class="icon-spacer">{{ member.member.details.firstName }}</span>
                <span v-if="member.member.details.gender === Gender.Male" v-tooltip="member.member.details.defaultAge >= 18 ? $t('%XK') : $t('%XL')" class="icon male blue icon-spacer" />
                <span v-if="member.member.details.gender === Gender.Female" v-tooltip="member.member.details.defaultAge >= 18 ? $t('%XM') : $t('%XN')" class="icon female pink icon-spacer" />
            </h1>

            <NewMemberNotice v-if="trust.isUnknown" :member="member" :trust="trust" @unsubscribe="unsubscribe" />

            <!-- Every tab gets the member through the attributes of SegmentedView -->
            <SegmentedView :initial-tab="initialTab" :tabs="tabs" v-bind="{ member }" @change="currentItem = $event" />
        </main>
    </div>
</template>

<script lang="ts" setup>
import SegmentedView from '#containers/SegmentedView.vue';
import { useAuth } from '#hooks/useAuth.ts';
import { useBackForward } from '#hooks/useBackForward.ts';
import { useFeatureFlagComputed } from '#hooks/useFeatureFlag.ts';
import { useGlobalEventListener } from '#hooks/useGlobalEventListener.ts';
import { useOrganization } from '#hooks/useOrganization.ts';

import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { TableActionSelection } from '#tables/classes/TableAction.ts';
import { ComponentWithProperties, usePop, usePresent } from '@stamhoofd/browser-navigation';
import type { Group, PlatformMember, PlatformRegistration } from '@stamhoofd/structures';
import { useMemberTrust } from '../attendance/useMemberTrust.ts';
import NewMemberNotice from '../attendance/NewMemberNotice.vue';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import MemberProfilePicture from '#members/components/MemberProfilePicture.vue';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Gender, GroupType, LimitedFilteredRequest } from '@stamhoofd/structures';
import { computed, watch } from 'vue';
import { useMembersObjectFetcher } from '../fetchers/useMembersObjectFetcher';
import { useMemberActions } from './classes/MemberActionBuilder';
import { useEditMember } from './composables/useEditMember';
import TableActionsContextMenu from '#tables/TableActionsContextMenu.vue';
import { useMemberViewLoaders } from '#members/memberViewLoaders.ts';

type PropType = {
    initialTab?: number | null;
    group?: Group | null;
} & ({
    member: PlatformMember;
    getNext?: (current: PlatformMember) => PlatformMember | null;
    getPrevious?: (current: PlatformMember) => PlatformMember | null;
} | {
    registration: PlatformRegistration;
    getNext?: (current: PlatformRegistration) => PlatformRegistration | null;
    getPrevious?: (current: PlatformRegistration) => PlatformRegistration | null;
});

const props = withDefaults(
    defineProps<PropType>(),
    {
        initialTab: null,
        group: null,
        registration: undefined,
        member: undefined,
    },
);
const member = computed(() => {
    if ('member' in props && props.member) {
        return props.member;
    } else if ('registration' in props && props.registration) {
        return props.registration.member;
    }
    throw new Error('Either member or registration prop must be provided');
}); ;
const auth = useAuth();
// Pop: the view is shown from a table on a small window, and presented in a popup otherwise
const pop = usePop();
const present = usePresent();
const showAttendance = useFeatureFlagComputed(attendanceFeatureFlag);
const showProfilePictures = useFeatureFlagComputed(profilePictureFeatureFlag);
const editMember = useEditMember();
const organization = useOrganization();
const memberViewLoaders = useMemberViewLoaders();

const tabs = computed(() => {
    const base = [{
        name: $t('%zM'),
        component: AsyncComponent(memberViewLoaders.details, {}),
    }];

    if (STAMHOOFD.userMode === 'platform') {
        base.push({
            name: $t('%1Ny'),
            component: AsyncComponent(() => import('./tabs/MemberPlatformMembershipTab.vue'), {}),
        });
    }

    if (organization.value && showAttendance.value) {
        base.push({
            name: $t('Aanwezigheden'),
            component: AsyncComponent(() => import('../attendance/MemberAttendanceTab.vue'), {}),
        });
    }

    if (organization.value && auth.hasAccessRight(AccessRight.MemberReadFinancialData)) {
        base.push({
            name: $t('%zN'),
            component: AsyncComponent(() => import('./tabs/MemberPaymentsTab.vue'), {}),
        });
    }

    return base;
});
const currentItem = tabs.value[0];

const tabIndex = computed(() => {
    return Math.max(0, tabs.value.findIndex(t => t.name === currentItem.name));
});

const hasWrite = computed(() => {
    return auth.canAccessPlatformMember(member.value, PermissionLevel.Write);
});

// eslint-disable-next-line @typescript-eslint/no-unsafe-argument
const { hasNext, hasPrevious, goBack, goForward, showBackForward } = useBackForward<PlatformMember | PlatformRegistration, 'member' | 'registration', PropType>('member' in props && props.member ? 'member' : 'registration', props as unknown as any, computed(() => {
    return { initialTab: tabIndex.value };
}));

const trust = useMemberTrust(member, computed(() => !!organization.value?.meta.showAttendances && showAttendance.value && hasWrite.value));
const buildActions = useMemberActions();

function getBuilder() {
    return buildActions({
        organizations: member.value.organizations,
        groups: member.value.filterGroups({ currentPeriod: true, includePending: false }),
        forceWriteAccess: hasWrite.value,
    });
}

let declinesOnceUnsubscribed = false;

async function unsubscribe() {
    declinesOnceUnsubscribed = true;
    await getBuilder().deleteRegistration([member.value]);
}

// Not before: the administrator can still cancel. Someone who registers again can keep the date of the first
// registration, so without this they could be trusted automatically.
watch(() => member.value.filterRegistrations({ types: [GroupType.Membership], organizationId: organization.value?.id }).length, async (count) => {
    if (declinesOnceUnsubscribed && count === 0) {
        declinesOnceUnsubscribed = false;
        await trust.decide(false, { silent: true });
    }
});

const objectFetcher = useMembersObjectFetcher();

async function showContextMenu(event: MouseEvent) {
    // Before loading the actions: the browser clears the target after the event
    const el = event.currentTarget! as HTMLElement;
    const bounds = el.getBoundingClientRect();

    const actions = await getBuilder().getActions({ includeMove: false, includeEdit: true, excludeEditButton: true });
    actions.push(...trust.getActions());

    const selection: TableActionSelection<PlatformMember> = {
        filter: new LimitedFilteredRequest({
            filter: {
                id: member.value.id,
            },
            limit: 2,
        }),
        fetcher: objectFetcher, // todo
        markedRows: new Map([[member.value.id, member.value]]),
        markedRowsAreSelected: true,
    };

    const displayedComponent = new ComponentWithProperties(TableActionsContextMenu, {
        x: bounds.left,
        y: bounds.bottom,
        xPlacement: 'right',
        yPlacement: 'bottom',
        anchor: el,
        actions,
        selection,
    });
    await present(displayedComponent.setDisplayStyle('overlay'));
}

async function editThisMember() {
    await editMember(member.value);
}

useGlobalEventListener('members-deleted', async (members) => {
    if (Array.isArray(members)) {
        for (const deletedMember of members) {
            if (deletedMember !== null && typeof deletedMember === 'object' && deletedMember.id === member.value.id) {
                await pop({ force: true });
                return;
            }
        }
    }
});

</script>
