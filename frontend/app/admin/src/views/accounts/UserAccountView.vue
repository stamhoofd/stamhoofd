<template>
    <div class="st-view">
        <STNavigationBar :title="title">
            <template #right>
                <button v-if="hasPrevious || hasNext" v-tooltip="$t('%1O5')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" @click="goBack" />
                <button v-if="hasNext || hasPrevious" v-tooltip="$t('%19q')" type="button" class="button icon arrow-down" :disabled="!hasNext" @click="goForward" />
            </template>
        </STNavigationBar>

        <main>
            <h1 v-copyable class="style-navigation-title style-copyable">
                {{ title }}
            </h1>

            <STList class="info">
                <STListItem>
                    <h3 class="style-definition-label">
                        {{ $t('%1FK') }}
                    </h3>
                    <p v-copyable class="style-definition-text style-copyable">
                        {{ user.email }}
                    </p>
                    <p v-if="user.hasAccount && !user.verified" class="style-description-small">
                        {{ $t('Nog niet geverifieerd') }}
                    </p>
                </STListItem>

                <STListItem v-if="userAccount.organization">
                    <h3 class="style-definition-label">
                        {{ $t('%1PI') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ userAccount.organization.name }}
                    </p>
                </STListItem>

                <STListItem>
                    <h3 class="style-definition-label">
                        {{ $t('Aanmelden via') }}
                    </h3>
                    <p class="style-definition-text" :class="{placeholder: loginMethodNames.length === 0}">
                        {{ loginMethodNames.length ? loginMethodNames.join(', ') : $t('Nog geen account aangemaakt') }}
                    </p>
                </STListItem>

                <STListItem>
                    <h3 class="style-definition-label">
                        {{ $t('%ZiA') }}
                    </h3>
                    <p v-if="user.hasTwoFactor" class="style-definition-text with-icons" data-testid="two-factor-status">
                        <span>{{ $t('%Zsb') }}</span>
                        <span class="icon success small primary" />
                    </p>
                    <p v-else class="style-definition-text" data-testid="two-factor-status">
                        {{ $t('%Qi') }}
                    </p>
                </STListItem>

                <STListItem>
                    <h3 class="style-definition-label">
                        {{ $t('Laatst actief') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ user.lastActiveAt ? formatDateTime(user.lastActiveAt) : $t('%1Io') }}
                    </p>
                </STListItem>

                <STListItem>
                    <h3 class="style-definition-label">
                        {{ $t('%1JJ') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ formatDate(userAccount.createdAt) }}
                    </p>
                </STListItem>

                <STListItem v-if="userAccount.outstandingBalance !== 0">
                    <h3 class="style-definition-label">
                        {{ $t('%76') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ formatPrice(userAccount.outstandingBalance) }}
                    </p>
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
                            <OrganizationAvatar v-if="row.organization" :organization="row.organization" />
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

            <ActionButtonsBox :title="$t('%16X')" :actions="actions" />
        </main>
    </div>
</template>

<script lang="ts" setup>
import { ComponentWithProperties, NavigationController, usePop, usePresent } from '@stamhoofd/browser-navigation';
import type { Decoder } from '@stamhoofd/common-encoding';
import { useImpersonation } from '@stamhoofd/components/admins/hooks/useImpersonation.ts';
import { useFreshAction } from '@stamhoofd/components/auth/useFreshAction.ts';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import ContextLogo from '@stamhoofd/components/context/ContextLogo.vue';
import OrganizationAvatar from '@stamhoofd/components/context/OrganizationAvatar.vue';
import { useBackForward } from '@stamhoofd/components/hooks/useBackForward.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { useUser } from '@stamhoofd/components/hooks/useUser.ts';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/components/overlays/Toast.ts';
import type { ActionButton } from '@stamhoofd/components/payments/components/ActionButtonsBox.vue';
import ActionButtonsBox from '@stamhoofd/components/payments/components/ActionButtonsBox.vue';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import type { BaseOrganization, Permissions } from '@stamhoofd/structures';
import type { UserAccountMember } from '@stamhoofd/structures/users/UserAccount.js';
import { UserAccount } from '@stamhoofd/structures/users/UserAccount.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import { getLoginMethodNames } from './getLoginMethodNames';

const props = defineProps<{
    userAccount: UserAccount;
    getNext: ((current: UserAccount) => UserAccount | null) | null;
    getPrevious: ((current: UserAccount) => UserAccount | null) | null;
}>();

const { goBack, goForward, hasNext, hasPrevious } = useBackForward('userAccount', props);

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

const actions = computed<ActionButton[]>(() => [
    {
        name: $t('%ZnL'),
        description: $t('Bekijk het platform zoals deze gebruiker het ziet. Je krijgt een link die je in een privévenster opent.'),
        icon: 'eye',
        asideIcon: 'key tiny stroke',
        testId: 'impersonate-account',
        enabled: canImpersonate(user.value),
        action: () => impersonate(user.value),
    },
    {
        name: $t('Tweestapsverificatie wissen'),
        description: $t('Verwijder alle methodes en herstelcodes als deze persoon er geen toegang meer toe heeft.'),
        icon: 'key',
        iconClass: 'error',
        listItemClass: 'theme-error',
        testId: 'reset-two-factor',
        enabled: !isMe.value && user.value.hasTwoFactor,
        action: resetTwoFactor,
    },
    {
        name: $t('%jp'),
        description: $t('Verwijder het account en alle koppelingen. Leden en bestellingen blijven bestaan.'),
        icon: 'trash',
        iconClass: 'error',
        listItemClass: 'theme-error',
        testId: 'delete-account',
        enabled: !isMe.value,
        action: deleteAccount,
    },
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
        title: $t('Tweestapsverificatie van {name} wissen?', { name: title.value }),
        description: $t('Alle methodes (authenticator-apps, passkeys en herstelcodes) worden verwijderd en deze persoon wordt overal afgemeld. De gebruiker en alle andere hoofdbeheerders krijgen hiervan een e-mail.'),
        confirmText: $t('%fE'),
        availabilityDelay: 2_000,
    })) {
        return;
    }

    if (!await CenteredMessage.confirm({
        title: $t('Heb je de identiteit van deze persoon gecontroleerd?'),
        description: $t('Ben je zeker dat je de identiteit van deze persoon hebt gecontroleerd als deze vroeg om de tweestapsverificatie te verwijderen? Zonder tweestapsverificatie volstaat het wachtwoord om toegang te krijgen tot dit account.'),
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
        Toast.success($t('De tweestapsverificatie is gewist')).show();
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
        ? $t('Let op: dit account of de gekoppelde leden hebben nog een openstaand bedrag van {price}.', { price: Formatter.price(props.userAccount.outstandingBalance) }) + ' '
        : '';

    if (!await CenteredMessage.confirm({
        title: $t('%Zn2', { name: title.value }),
        description: warning + $t('Het account en alle koppelingen worden definitief verwijderd. Leden, inschrijvingen en bestellingen blijven bestaan. Je kan dit niet ongedaan maken.'),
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

        GlobalEventBus.sendEvent('user-accounts-deleted', [props.userAccount]).catch(console.error);
        Toast.success($t('Het account is verwijderd')).show();
        await pop({ force: true });
    } catch (e) {
        Toast.fromError(e).show();
    }

    busy.value = false;
}
</script>
