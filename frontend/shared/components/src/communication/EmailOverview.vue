<template>
    <div class="st-view">
        <ViewNavigationBar :actions="emailActions" has-toolbar :title="title" />

        <main>
            <STTitle>
                {{ title }}
                <template v-if="statusTag" #suffix>
                    <STTag :label="statusTag.label" :icon="statusTag.icon" :variant="statusTag.variant" :progress="statusTag.progress" />
                </template>
            </STTitle>

            <template v-if="email.emailErrors && email.status === EmailStatus.Failed">
                <div v-for="(error, index) in email.emailErrors.errors" :key="index" class="error-box">
                    {{ error.getHuman() }}
                </div>
            </template>

            <template v-if="email.status !== EmailStatus.Queued && email.status !== EmailStatus.Sending && email.recipientsErrors && email.recipientsStatus === EmailRecipientsStatus.NotCreated">
                <div v-for="(error, index) in email.recipientsErrors.errors" :key="index" class="error-box">
                    {{ error.getHuman() }}
                </div>
            </template>

            <button v-if="email.spamComplaintsCount" class="error-box selectable" type="button" @click="navigate(Routes.Complaints)">
                <span>{{ email.spamComplaintsCount > 1
                    ? $t('%1EX', {count: email.spamComplaintsCount})
                    : $t('%Zfx') }}</span>
                <span class="button text">
                    {{ $t('%1EY') }}
                </span>
            </button>

            <button v-if="email.hardBouncesCount" class="error-box selectable" type="button" @click="navigate(Routes.HardBounces)">
                <span>{{ email.hardBouncesCount > 1
                    ? $t('%1EZ', {count: email.hardBouncesCount})
                    : $t('%ZgD') }}</span>
                <span class="button text">
                    {{ $t('%1EY') }}
                </span>
            </button>

            <button v-if="email.softBouncesCount" class="warning-box selectable" type="button" @click="navigate(Routes.SoftBounces)">
                <span>{{ email.softBouncesCount > 1
                    ? $t('%1Ea', {count: email.softBouncesCount})
                    : $t('%Zfy') }}</span>
                <span class="button text">
                    {{ $t('%1EY') }}
                </span>
            </button>

            <p v-if="email.failedCount > 0" class="error-box selectable" @click="navigate(Routes.Failed)">
                <span v-if="email.failedCount === 1">
                    {{ $t('%1Eb') }}
                </span>
                <span v-else>{{ $t('%1Ew', {
                    count: email.failedCount
                }) }}</span>
                <span class="button text">
                    {{ $t('%1EY') }}
                </span>
            </p>

            <p v-if="email.softFailedCount > 0" class="warning-box selectable" @click="navigate(Routes.Failed)">
                <span v-if="email.softFailedCount === 1">
                    {{ $t('%1Ec') }}
                </span>
                <span v-else>{{ $t('%1Ex', {
                    count: email.softFailedCount
                }) }}</span>
                <span class="button text">
                    {{ $t('%1EY') }}
                </span>
            </p>

            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem v-if="email.sentAt && email.status === EmailStatus.Sent" icon="clock" :label="$t('%1F5')" :value="formatDateTime(email.sentAt)" />
                <STDefinitionListItem v-else icon="clock" :label="$t('%1JJ')" :value="formatDateTime(email.createdAt)" />
                <STDefinitionListItem icon="email" :label="$t('%1Fd')" :value="sender" :description="sender === email.fromAddress ? null : email.fromAddress" />
                <EmailRecipientsDefinitionItems :key="email.id" :email="email" @open="navigate(Routes.Recipients)" />
                <STDefinitionListItem v-if="email.membersCount && email.status !== EmailStatus.Draft" icon="user" :label="$t('%1EH')" :value="formatInteger(email.membersCount)" selectable @click="navigate(Routes.Members)" />
                <STDefinitionListItem v-if="email.user && (!user || email.user.id !== user.id)" icon="user" :label="$t('%1Ee')" :value="email.user.name ? `${email.user.name} (${email.user.email})` : email.user.email" :description="$t('%1Ef')" />
                <STDefinitionListItem v-if="email.status !== EmailStatus.Draft && !email.sendAsEmail && email.showInMemberPortal" icon="eye" :label="$t('Zichtbaar in')" :value="$t('Enkel het ledenportaal, niet verzonden als e-mail')" />
                <STDefinitionListItem v-if="email.status !== EmailStatus.Draft && email.sendAsEmail && !email.showInMemberPortal && email.recipientFilter.canShowInMemberPortal" icon="eye" :label="$t('Zichtbaar in')" :value="$t('Enkel e-mail, niet in het ledenportaal')" />
            </STDefinitionList>

            <EmailPreviewBox :email="email" />
        </main>

        <ViewActionsToolbar :actions="emailActions" />
    </div>
</template>

<script lang="ts" setup>
import { ComponentWithProperties, defineRoutes, NavigationController, useNavigate, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';

import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant.ts';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import ViewNavigationBar from '#navigation/ViewNavigationBar.vue';
import type { SecondaryViewAction } from '#navigation/viewActions.ts';
import ViewActionsToolbar from '#navigation/ViewActionsToolbar.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useAuth } from '#hooks/useAuth.ts';
import { useInterval } from '#hooks/useInterval.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { useUser } from '#hooks/useUser.ts';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { EmailPreview, EmailRecipientsStatus, EmailStatus } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { computed, ref } from 'vue';

import EmailPreviewBox from './components/EmailPreviewBox.vue';
import EmailRecipientsDefinitionItems from './components/EmailRecipientsDefinitionItems.vue';

import { useEmailStatus } from './hooks/useEmailStatus';
import { usePatchEmail } from './hooks/usePatchEmail';
import { useUpdateEmail } from './hooks/useUpdateEmail';

const props = defineProps<{
    email: EmailPreview;
}>();

const title = computed(() => {
    return props.email.replacedSubject || $t('%1D1');
});
const auth = useAuth();
const getEmailStatus = useEmailStatus();
const status = computed(() => {
    return getEmailStatus(props.email);
});
/** Next to the title. */
const statusTag = computed<{ label: string; icon?: string; variant?: IconVariant; progress?: number } | null>(() => {
    const text = status.value?.text ?? '';
    if (props.email.deletedAt) {
        return { label: text, icon: 'trash', variant: 'error' };
    }
    switch (props.email.status) {
        case EmailStatus.Draft: return { label: text, icon: 'edit' };
        case EmailStatus.Failed: return { label: text, icon: 'error', variant: 'error' };
        case EmailStatus.Sent: return { label: $t('%1D4'), icon: 'success', variant: 'success' };
        case EmailStatus.Queued:
        case EmailStatus.Sending: return { label: text, progress: status.value?.progress ?? 0 };
        default: return null;
    }
});
const sender = computed(() => {
    const { organization: sendingOrganization, fromName, fromAddress } = props.email;
    if (!organization.value && sendingOrganization && fromName && sendingOrganization.name !== fromName) {
        return `${sendingOrganization.name} (${fromName})`;
    }
    return fromName || sendingOrganization?.name || fromAddress;
});
const navigate = useNavigate();
const { patchEmail } = usePatchEmail();
const present = usePresent();
const user = useUser();
const organization = useOrganization();

enum Routes {
    Members = 'leden',
    Recipients = 'ontvangers',
    Complaints = 'complaints',
    HardBounces = 'hard-bounces',
    SoftBounces = 'soft-bounces',
    Failed = 'mislukt',
}

defineRoutes([
    {
        url: Routes.Members,
        component: async () => (await import('../members/MembersTableView.vue')).default,
        defaultProperties: () => {
            return {
                customFilter: {
                    emails: {
                        $elemMatch: {
                            id: props.email.id,
                        },
                    },
                },
                customTitle: $t('%1EH'),
                customEstimatedRows: props.email.membersCount || 0,
            };
        },
    },
    {
        url: Routes.Recipients,
        component: async () => (await import('./EmailRecipientsTableView.vue')).default,
        defaultProperties: () => {
            return {
                email: props.email,
            };
        },
    },
    {
        url: Routes.Complaints,
        component: async () => (await import('./EmailRecipientsTableView.vue')).default,
        defaultProperties: () => {
            return {
                email: props.email,
                filterType: 'complaints',
                filter: {
                    spamComplaintError: {
                        $neq: null,
                    },
                },
            };
        },
    },
    {
        url: Routes.HardBounces,
        component: async () => (await import('./EmailRecipientsTableView.vue')).default,
        defaultProperties: () => {
            return {
                email: props.email,
                filterType: 'hard-bounces',
                filter: {
                    hardBounceError: {
                        $neq: null,
                    },
                },
            };
        },
    },
    {
        url: Routes.SoftBounces,
        component: async () => (await import('./EmailRecipientsTableView.vue')).default,
        defaultProperties: () => {
            return {
                email: props.email,
                filterType: 'soft-bounces',
                filter: {
                    softBounceError: {
                        $neq: null,
                    },
                },
            };
        },
    },
    {
        url: Routes.Failed,
        component: async () => (await import('./EmailRecipientsTableView.vue')).default,
        defaultProperties: () => {
            return {
                email: props.email,
                filterType: 'failed',
                filter: {
                    failError: {
                        $neq: null,
                    },
                },
            };
        },
    },
]);

const { updateEmail } = useUpdateEmail(props.email);
useInterval(async ({ stop }) => {
    if (props.email.status !== EmailStatus.Sending && props.email.status !== EmailStatus.Queued) {
        if (props.email.status !== EmailStatus.Failed && props.email.status !== EmailStatus.Draft) {
            // don't stop, otherwise the resume button won't work
            stop();
        }
        return;
    }
    await updateEmail();
}, 5_000);

const isRetryingEmail = ref(false);
const isDeletingEmail = ref(false);
async function retrySending() {
    if (isRetryingEmail.value) {
        return;
    }
    if (!await CenteredMessage.confirm({
        title: $t('%1Es'),
        confirmText: $t('%1Et'),
        description: $t('%1Eu'),
    })) {
        return;
    }

    isRetryingEmail.value = true;
    try {
        await patchEmail(props.email, EmailPreview.patch({
            id: props.email.id,
            status: EmailStatus.Queued,
        }));
    } catch (e) {
        // Handled by the hook
        Toast.fromError(e).show();
    }
    isRetryingEmail.value = false;
}

async function doDelete() {
    if (isDeletingEmail.value) {
        return;
    }
    if (!await CenteredMessage.confirm({
        title: $t('%ZmY', { subject: title.value }),
        confirmText: $t('%55'),
        description: props.email.status === EmailStatus.Draft ? $t('%1Fc') : $t('%1Er'),
        destructive: true,
        availabilityDelay: 2_000,
    })) {
        return;
    }

    isDeletingEmail.value = true;
    try {
        await patchEmail(props.email, EmailPreview.patch({
            id: props.email.id,
            deletedAt: new Date(),
        }));
    } catch (e) {
        // Handled by the hook
        Toast.fromError(e).show();
    }
    isDeletingEmail.value = false;
}

async function editEmail() {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('#email/EmailView.vue'), {
                    recipientFilterOptions: [],
                    editEmail: props.email,
                    // Translations are only supported when the language of the recipients is known,
                    // which is currently only the case for webshop orders
                    supportsTranslations: STAMHOOFD.environment === 'development' || (organization.value && organization.value.language === null) || (props.email.recipientFilter.filters.length > 0 && props.email.recipientFilter.filters.every(f => f.type === EmailRecipientFilterType.Orders)),
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

const canEdit = computed(() => props.email.deletedAt === null && props.email.status !== EmailStatus.Sending && props.email.status !== EmailStatus.Queued && auth.canAccessEmail(props.email, PermissionLevel.Write));

const emailActions = computed<SecondaryViewAction[]>(() => !canEdit.value
    ? []
    : [
            { name: $t('%1EU'), placement: 'main', icon: 'retry', loading: isRetryingEmail.value, enabled: props.email.status === EmailStatus.Failed, action: retrySending },
            { name: $t('%1EV'), placement: 'main', icon: 'send', enabled: props.email.status === EmailStatus.Draft, action: editEmail },
            { name: $t('%1EW'), placement: 'icon', icon: 'edit', enabled: props.email.status !== EmailStatus.Draft, action: editEmail },
            { name: $t('%1Ep'), icon: 'eye-off', enabled: props.email.status !== EmailStatus.Draft && !!props.email.recipientFilter.canShowInMemberPortal, action: editSendSettings },
            { name: $t('%CJ'), icon: 'trash', destructive: true, loading: isDeletingEmail.value, enabled: auth.canAccessEmail(props.email, PermissionLevel.Full), action: doDelete },
        ]);

async function editSendSettings() {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('../email/EmailSendSettingsView.vue'), {
                    editEmail: props.email,
                    willSend: false,
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

</script>
