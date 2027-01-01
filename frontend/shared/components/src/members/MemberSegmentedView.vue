<template>
    <div class="st-view member-segmented-view">
        <STNavigationBar :title="nickname ?? member.member.details.name">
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
                    <MemberProfilePicture ref="picture" :member="member" :editable="hasWrite" />
                </span>
                <span class="icon-spacer">{{ nickname ?? member.member.details.firstName }}</span>
                <EditNicknameButton v-if="hasWrite" :member="member" />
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
import { InMemoryTableAction, MenuTableAction } from '#tables/classes/TableAction.ts';
import { ComponentWithProperties, usePop, usePresent } from '@stamhoofd/browser-navigation';
import type { Group, PlatformMember, PlatformRegistration } from '@stamhoofd/structures';
import { useMemberAttendances } from '../attendance/useMemberAttendances.ts';
import { useMemberTrust } from '../attendance/useMemberTrust.ts';
import NewMemberNotice from '../attendance/NewMemberNotice.vue';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import EditNicknameButton from '#members/components/EditNicknameButton.vue';
import MemberProfilePicture from '#members/components/MemberProfilePicture.vue';
import { useMemberNickname } from '#members/hooks/useMemberNickname.ts';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { GroupType, LimitedFilteredRequest } from '@stamhoofd/structures';
import { computed, useTemplateRef } from 'vue';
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

/** Someone is a member until the period of their group ended, or the organization started a new one: the same as in MemberTrustService. */
const currentGroups = computed(() => !organization.value
    ? []
    : member.value.filterGroups({ types: [GroupType.Membership], organizationId: organization.value.id })
            .filter(({ periodId, settings: { period } }) => periodId === organization.value!.period.period.id || !period || period.endDate >= new Date()));
const canTrust = computed(() => showAttendance.value
    && auth.canAccessMemberOfOrganization(member.value, PermissionLevel.Write)
    && currentGroups.value.length > 0);
const trust = useMemberTrust(member, canTrust);
const attendances = useMemberAttendances();
const picture = useTemplateRef('picture');
const buildActions = useMemberActions();
const { hasNickname, nickname, editText: nicknameText, edit: editNickname } = useMemberNickname(() => member.value);

function getBuilder(groups = member.value.filterGroups({ currentPeriod: true, includePending: false })) {
    return buildActions({
        organizations: member.value.organizations,
        groups,
        forceWriteAccess: hasWrite.value,
    });
}

/** Only from this organization: a checkout can't change the registrations of more than one. */
async function unsubscribe() {
    // The server refuses all of them when one is in a group this administrator can only read
    const groups = currentGroups.value.filter(group => member.value.filterRegistrations({ groups: [group] })
        .some(registration => auth.canAccessRegistration(registration, organization.value!, PermissionLevel.Write)));
    await getBuilder(groups.length ? groups : currentGroups.value).deleteRegistration([member.value]);
}

const objectFetcher = useMembersObjectFetcher();

async function showContextMenu(event: MouseEvent) {
    // Before loading the actions: the browser clears the target after the event
    const el = event.currentTarget! as HTMLElement;
    const bounds = el.getBoundingClientRect();

    const actions = await getBuilder().getActions({ includeMove: false, includeEdit: true, excludeEditButton: true });
    actions.push(...trust.getActions());
    if (hasNickname.value && hasWrite.value) {
        actions.push(new InMemoryTableAction<PlatformMember>({
            name: nicknameText.value,
            icon: 'label',
            priority: 1,
            groupIndex: 7,
            singleSelection: true,
            handler: editNickname,
        }));
    }
    const pictureAction = picture.value?.viewAction;
    if (pictureAction) {
        const settings = { name: pictureAction.name, icon: pictureAction.icon, priority: 0, groupIndex: 7, singleSelection: true };
        actions.push(pictureAction.childMenu
            ? new MenuTableAction<PlatformMember>({ ...settings, childMenu: pictureAction.childMenu.getComponent() })
            : new InMemoryTableAction<PlatformMember>({ ...settings, handler: pictureAction.action }));
    }
    if (attendances.canView(member.value)) {
        // Next to the history
        actions.push(new InMemoryTableAction<PlatformMember>({
            name: $t('Aanwezigheden'),
            icon: 'check-list-filled',
            priority: 2,
            groupIndex: 7,
            singleSelection: true,
            handler: async () => await attendances.open(member.value),
        }));
    }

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
