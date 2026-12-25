<template>
    <div class="st-view">
        <ViewNavigationBar :title="title" :actions="actions">
            <template #right>
                <button v-if="showBackForward" v-tooltip="$t('%1O5')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" @click="goBack" />
                <button v-if="showBackForward" v-tooltip="$t('%19q')" type="button" class="button icon arrow-down" :disabled="!hasNext" @click="goForward" />
            </template>
        </ViewNavigationBar>

        <main>
            <h1 v-copyable class="style-navigation-title style-copyable">
                {{ title }}
            </h1>

            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem icon="email" :label="$t('%1FK')" :description="user.hasAccount && !user.verified ? $t('%aAE') : null">
                    <EmailAddresses :emails="[user.email]" />
                </STDefinitionListItem>
                <STDefinitionListItem v-if="userAccount.outstandingBalance !== 0" icon="receipt" :label="$t('%76')" :value="formatPrice(userAccount.outstandingBalance)" />
                <STDefinitionListItem icon="history" :label="$t('%a9o')" :value="user.lastActiveAt ? formatDateTime(user.lastActiveAt) : null" :placeholder="$t('%1Io')" />
                <STDefinitionListItem icon="clock" :label="$t('%1JJ')" :value="formatDate(userAccount.createdAt)" />
                <STDefinitionListItem icon="company" :label="$t('%1PI')" :value="userAccount.organization?.name" />
                <STDefinitionListItem icon="key" :label="$t('%aAA')" :value="loginMethodNames.join(', ')" :placeholder="$t('%a9k')" />
                <STDefinitionListItem icon="lock" :label="$t('%ZiA')">
                    <span data-testid="two-factor-status">{{ user.hasTwoFactor ? $t('%Zsb') : $t('%Qi') }}</span>
                    <template v-if="user.hasTwoFactor" #suffix>
                        <STIcon name="success" size="small" variant="success" />
                    </template>
                </STDefinitionListItem>
            </STDefinitionList>

            <STList v-if="canImpersonate(user)">
                <STListItem selectable left-align="center" data-testid="impersonate-account" @click="impersonate(user)">
                    <template #left>
                        <STIcon name="eye" />
                    </template>
                    <STListItemTitle :title="$t('%ZnL')" :level="2" />
                    <template #right>
                        <STListItemArrow />
                    </template>
                </STListItem>
            </STList>

            <template v-if="userAccount.members.length">
                <hr>
                <h2>{{ $t('%1EH') }}</h2>

                <STList class="illustration-list">
                    <STListItem v-for="member of userAccount.members" :key="member.id" :selectable="true" data-testid="open-member-button" @click="openMember(member)">
                        <template #left>
                            <figure v-color="member.id" class="style-image-with-icon">
                                <figure>
                                    <span>{{ Formatter.firstLetters(member.firstName, 2) }}</span>
                                </figure>
                            </figure>
                        </template>

                        <h3 class="style-title-list">
                            {{ member.name }}
                        </h3>
                        <p v-if="member.birthDay" class="style-description-small">
                            {{ formatDate(member.birthDay, true) }}
                        </p>

                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>
                </STList>
            </template>

            <template v-if="permissionRows.length">
                <hr>
                <h2>{{ $t('%fW') }}</h2>

                <STList class="illustration-list">
                    <STListItem v-for="row of permissionRows" :key="row.id">
                        <template #left>
                            <OrganizationThumbnail v-if="row.organization" :organization="row.organization" />
                            <ContextLogo v-else :organization="null" app="admin" />
                        </template>

                        <h3 class="style-title-list">
                            {{ row.name }}
                        </h3>
                        <p class="style-description-small">
                            {{ row.description }}
                        </p>
                    </STListItem>
                </STList>
            </template>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { ComponentWithProperties, NavigationController, usePop, usePresent } from '@stamhoofd/browser-navigation';
import type { Decoder } from '@stamhoofd/common-encoding';
import { useImpersonation } from '@stamhoofd/components/admins/hooks/useImpersonation.ts';
import { useFreshAction } from '@stamhoofd/components/auth/useFreshAction.ts';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import ContextLogo from '@stamhoofd/components/context/ContextLogo.vue';
import EmailAddresses from '@stamhoofd/components/email/EmailAddresses.vue';
import OrganizationThumbnail from '@stamhoofd/components/thumbnails/OrganizationThumbnail.vue';
import { useBackForward } from '@stamhoofd/components/hooks/useBackForward.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { useUser } from '@stamhoofd/components/hooks/useUser.ts';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { SecondaryViewAction } from '@stamhoofd/components/navigation/viewActions.ts';
import ViewNavigationBar from '@stamhoofd/components/navigation/ViewNavigationBar.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import type { BaseOrganization, Permissions } from '@stamhoofd/structures';
import type { UserAccountMember } from '@stamhoofd/structures/users/UserAccount.js';
import { UserAccount } from '@stamhoofd/structures/users/UserAccount.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import { getLoginMethodNames } from './getLoginMethodNames';

const props = defineProps<{
    userAccount: UserAccount;
    getNext: ((current: UserAccount) => UserAccount | null) | null;
    getPrevious: ((current: UserAccount) => UserAccount | null) | null;
}>();

const { goBack, goForward, hasNext, hasPrevious, showBackForward } = useBackForward('userAccount', props);

const context = useContext();
const owner = useRequestOwner();
const platform = usePlatform();
const me = useUser();
const pop = usePop();
const present = usePresent();
const runFresh = useFreshAction();
const { canImpersonate, impersonate } = useImpersonation();

const busy = ref(false);

const user = computed(() => props.userAccount.user);
const title = computed(() => user.value.name || user.value.email);
const isMe = computed(() => user.value.id === me.value?.id);

const loginMethodNames = computed(() => getLoginMethodNames(props.userAccount, platform.value, { includePassword: true }));

function describePermissions(permissions: Permissions): string {
    if (permissions.level === PermissionLevel.Full) {
        return $t('%Yb');
    }

    const names = [
        ...permissions.roles.map(role => role.name),
        ...permissions.responsibilities.flatMap((record) => {
            const responsibility = platform.value.config.responsibilities.find(r => r.id === record.responsibilityId);
            return responsibility ? [responsibility.name] : [];
        }),
    ];

    return names.length ? Formatter.uniqueArray(names).join(', ') : $t('%1B3');
}

const permissionRows = computed(() => {
    const permissions = user.value.permissions;
    if (!permissions) {
        return [];
    }

    const rows: { id: string; name: string; description: string; organization: BaseOrganization | null }[] = [];

    if (permissions.globalPermissions && !permissions.globalPermissions.isEmpty) {
        rows.push({
            id: 'platform',
            name: $t('%IW'),
            description: describePermissions(permissions.globalPermissions),
            organization: null,
        });
    }

    for (const organization of props.userAccount.permissionOrganizations) {
        const organizationPermissions = permissions.organizationPermissions.get(organization.id);
        if (!organizationPermissions || organizationPermissions.isEmpty) {
            continue;
        }

        rows.push({
            id: organization.id,
            name: organization.name,
            description: describePermissions(organizationPermissions),
            organization,
        });
    }

    return rows;
});

const actions = computed<SecondaryViewAction[]>(() => [
    { name: $t('%aA2'), icon: 'key', destructive: true, enabled: !isMe.value && user.value.hasTwoFactor, action: resetTwoFactor },
    { name: $t('%jp'), icon: 'trash', destructive: true, enabled: !isMe.value, action: deleteAccount },
]);

async function openMember(accountMember: UserAccountMember) {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('@stamhoofd/components/members/AsyncMemberSegmentedView.vue'), {
                    memberId: accountMember.id,
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function resetTwoFactor() {
    if (busy.value) {
        return;
    }

    if (!await CenteredMessage.confirm({
        title: $t('%aAC', { name: title.value }),
        description: $t('%aA3'),
        confirmText: $t('%fE'),
        availabilityDelay: 2_000,
    })) {
        return;
    }

    if (!await CenteredMessage.confirm({
        title: $t('%aA8'),
        description: $t('%a9v'),
        confirmText: $t('%C3'),
        availabilityDelay: 2_000,
    })) {
        return;
    }

    busy.value = true;

    try {
        const response = await runFresh(() => context.value.authenticatedServer.request({
            method: 'POST',
            path: `/admin/users/${user.value.id}/reset-two-factor`,
            decoder: UserAccount as Decoder<UserAccount>,
            shouldRetry: false,
            owner,
        }));

        props.userAccount.deepSet(response.data);
        Toast.success($t('%aA4')).show();
    } catch (e) {
        Toast.fromError(e).show();
    }

    busy.value = false;
}

async function deleteAccount() {
    if (busy.value) {
        return;
    }

    const warning = props.userAccount.outstandingBalance > 0
        ? $t('%aAH', { price: Formatter.price(props.userAccount.outstandingBalance) }) + ' '
        : '';

    if (!await CenteredMessage.confirm({
        title: $t('%Zn2', { name: title.value }),
        description: warning + $t('%a9p'),
        confirmText: $t('%55'),
        availabilityDelay: 2_000,
    })) {
        return;
    }

    busy.value = true;

    try {
        await runFresh(() => context.value.authenticatedServer.request({
            method: 'DELETE',
            path: `/admin/users/${user.value.id}`,
            shouldRetry: false,
            owner,
        }));

        GlobalEventBus.sendEvent('user-accounts-deleted', [props.userAccount]).catch(reportCaughtException('browser.application.event_listener'));
        Toast.success($t('%aAN')).show();
        await pop({ force: true });
    } catch (e) {
        Toast.fromError(e).show();
    }

    busy.value = false;
}
</script>
