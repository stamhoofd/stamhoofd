<template>
    <LoadingViewTransition>
        <div class="st-view">
            <STNavigationBar :title="title" />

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

                <template v-if="canManageEmailAddress && wasBlocked">
                    <hr>
                    <h2>{{ $t('%16X') }}</h2>

                    <STList>
                        <STListItem v-if="isBlocked" :selectable="true" element-name="button" @click="unblockEmailAddress">
                            <template #left>
                                <STThumbnail size="large" icon="email" variant="error" badge="unlock" badge-variant="error" badge-size="medium" badge-outlined />
                            </template>
                            <h3 class="style-title-list">
                                {{ $t('%1Gg') }}
                            </h3>
                            <p class="style-description-small">
                                {{ $t('%1Gh') }}
                            </p>

                            <template #right>
                                <Spinner v-if="isUnblockingEmailAddress" />
                                <span v-else class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>

                        <STListItem v-else-if="wasBlocked">
                            <template #left>
                                <STThumbnail size="large" icon="email" variant="success" badge="success" badge-size="medium" badge-outlined />
                            </template>
                            <h3 class="style-title-list">
                                {{ $t('%1Gi') }}
                            </h3>
                            <p class="style-description-small">
                                {{ $t('%1Gj') }}
                            </p>
                        </STListItem>
                    </STList>
                </template>
            </main>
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
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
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
const wasBlocked = isBlocked.value;

const auth = useAuth();
const canManageEmailAddress = computed(() => auth.hasFullAccess() || auth.hasPlatformFullAccess());

const isUnblockingEmailAddress = ref(false);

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
