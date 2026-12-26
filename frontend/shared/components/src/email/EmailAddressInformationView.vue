<template>
    <LoadingViewTransition>
        <div class="st-view">
            <ViewNavigationBar :title="title" :actions="actions" has-toolbar />

            <main>
                <h1>
                    {{ title }}
                </h1>

                <STDefinitionList :aria-label="$t('%YI')">
                    <STDefinitionListItem :label="$t('%1FK')" :value="emailInformation.email" copyable />
                    <STDefinitionListItem v-if="emailInformation.markedAsSpam" :label="$t('%1M9')" variant="warning">
                        <I18nComponent :t="$t('%1MA')">
                            <template #button="{content}">
                                <a class="inline-link" :href="LocalizedDomains.getDocs('spam-complaints')" target="_blank">
                                    {{ content }}
                                </a>
                            </template>
                        </I18nComponent>
                    </STDefinitionListItem>
                    <STDefinitionListItem v-if="emailInformation.hardBounce" :label="$t('%1F8')" variant="warning">
                        <I18nComponent :t="$t('%1MB')">
                            <template #button="{content}">
                                <a class="inline-link" :href="LocalizedDomains.getDocs('bounces')" target="_blank">
                                    {{ content }}
                                </a>
                            </template>
                        </I18nComponent>
                    </STDefinitionListItem>
                    <STDefinitionListItem v-if="emailInformation.unsubscribedAll" :label="$t('%1MC')" :value="$t('%1MD')" variant="warning" />
                    <STDefinitionListItem v-if="emailInformation.unsubscribedMarketing" :label="$t('%1ME')" :value="$t('%1MF')" variant="warning" />
                </STDefinitionList>
            </main>

            <ViewActionsToolbar :actions="actions" />
        </div>
    </LoadingViewTransition>
</template>

<script setup lang="ts">
import { reportBrowserException } from '#errors/reportCaughtException';
import I18nComponent from '@stamhoofd/frontend-i18n/I18nComponent';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { EmailInformation } from '@stamhoofd/structures';
import { computed, ref } from 'vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import type { SecondaryViewAction } from '#navigation/viewActions.ts';
import ViewNavigationBar from '#navigation/ViewNavigationBar.vue';
import ViewActionsToolbar from '#navigation/ViewActionsToolbar.vue';
import { CenteredMessage } from '../overlays/CenteredMessage';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import LoadingViewTransition from '#containers/LoadingViewTransition.vue';
import { useAuth } from '../hooks/useAuth';
import { useContext } from '../hooks/useContext';

const props = defineProps<{
    emailInformation: EmailInformation;
}>();

const title = $t('%1MG');

const context = useContext();
const owner = useRequestOwner();

const isBlocked = computed(() => props.emailInformation.markedAsSpam || props.emailInformation.hardBounce || props.emailInformation.unsubscribedAll);

const auth = useAuth();
const canManageEmailAddress = computed(() => auth.hasFullAccess() || auth.hasPlatformFullAccess());

const isUnblockingEmailAddress = ref(false);

const actions = computed<SecondaryViewAction[]>(() => [
    { name: $t('%1Gg'), placement: 'main', icon: 'unlock', loading: isUnblockingEmailAddress.value, enabled: canManageEmailAddress.value && isBlocked.value, action: unblockEmailAddress },
]);

async function unblockEmailAddress() {
    if (isUnblockingEmailAddress.value) {
        return;
    }
    if (!await CenteredMessage.confirm({
        title: $t('%1Gr'),
        confirmText: $t('%1Gs'),
        description: $t('%1Gt'),
    })) {
        return;
    }

    isUnblockingEmailAddress.value = true;
    try {
        await context.value.authenticatedServer.request({
            method: 'POST',
            path: '/email/manage',
            body: {
                email: props.emailInformation.email,
                markedAsSpam: false,
                hardBounce: false,
                unsubscribedAll: false,
            },
            owner,
            shouldRetry: false,
        });

        props.emailInformation.markedAsSpam = false;
        props.emailInformation.hardBounce = false;
        props.emailInformation.unsubscribedAll = false;

        Toast.success(
            $t('%1Gu', { email: props.emailInformation.email || '' }),
        ).setIcon('unlock green').show();
    } catch (e) {
        reportBrowserException('browser.components.email_address_information_view', e);
        console.error('Failed to unblock email address', e);
        Toast.fromError(e).show();
    } finally {
        isUnblockingEmailAddress.value = false;
    }
}
</script>
