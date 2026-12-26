<template>
    <LoadingViewTransition>
        <div v-if="!loadingDuplicates" class="st-view">
            <STNavigationBar :title="title">
                <template #right>
                    <button v-if="showBackForward" v-tooltip="$t('%1Ey')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" @click="goBack" />
                    <button v-if="showBackForward" v-tooltip="$t('%1Ez')" type="button" class="button icon arrow-down" :disabled="!hasNext" @click="goForward" />
                </template>
            </STNavigationBar>

            <main>
                <STTitle>
                    {{ title }}
                    <template v-if="statusTag" #suffix>
                        <STTag :label="statusTag.label" :icon="statusTag.icon" :variant="statusTag.variant" />
                    </template>
                </STTitle>

                <p v-if="recipient.previousFailError && !recipient.failError" class="info-box">
                    {{ $t('%1Ge') }}
                </p>

                <p v-if="recipient.sentAt && emailAddresSettings && (emailAddresSettings.unsubscribedAll || emailAddresSettings.unsubscribedMarketing)" class="info-box">
                    <I18nComponent :t="$t('%1Gf')" />
                </p>

                <p v-if="recipient.spamComplaintError" class="error-box">
                    <I18nComponent :t="$t('%1F0')">
                        <template #button="{content}">
                            <a class="inline-link" :href="$domains.getDocs('spam-complaints')" target="_blank">
                                {{ content }}
                            </a>
                        </template>
                    </I18nComponent>
                </p>

                <p v-if="recipient.hardBounceError" class="error-box">
                    <I18nComponent :t="$t('%1F1')">
                        <template #button="{content}">
                            <a class="inline-link" :href="$domains.getDocs('bounces')" target="_blank">
                                {{ content }}
                            </a>
                        </template>
                    </I18nComponent>
                </p>

                <p v-if="recipient.softBounceError" class="warning-box">
                    <I18nComponent :t="$t('%1F2')">
                        <template #button="{content}">
                            <a class="inline-link" :href="$domains.getDocs('bounces')" target="_blank">
                                {{ content }}
                            </a>
                        </template>
                    </I18nComponent>
                </p>

                <p v-if="deduplicatedOf.length > 0" class="info-box">
                    {{ $t('%1F3') }}
                </p>

                <STDefinitionList :aria-label="$t('%YI')">
                    <STDefinitionListItem v-if="recipient.sentAt" icon="clock" :label="$t('%1F5')" :value="formatDateTime(recipient.sentAt)" />
                    <STDefinitionListItem v-if="recipient.failError && isSoftEmailRecipientError(recipient.failError)" icon="send" :label="$t('%1F6')" :value="recipient.failError.getHuman()" variant="warning" />
                    <STDefinitionListItem v-else-if="recipient.failError" icon="send" :label="$t('%1F7')" :value="recipient.failError.getHuman()" variant="error" />
                    <STDefinitionListItem v-if="recipient.hardBounceError" icon="send" :label="$t('%1F8')" :value="bounceErrorToHuman(recipient.hardBounceError) || recipient.hardBounceError" variant="error">
                        <template v-if="bounceErrorToHuman(recipient.hardBounceError)" #footer>
                            <STSecondaryText :label="recipient.hardBounceError" />
                        </template>
                    </STDefinitionListItem>
                    <STDefinitionListItem v-if="recipient.softBounceError" icon="send" :label="$t('%1F9')" :value="bounceErrorToHuman(recipient.softBounceError) || recipient.softBounceError" variant="warning">
                        <template v-if="bounceErrorToHuman(recipient.softBounceError)" #footer>
                            <STSecondaryText :label="recipient.softBounceError" />
                        </template>
                    </STDefinitionListItem>
                    <STDefinitionListItem icon="email" :label="$t('%1FK')" :value="recipient.email" copyable />
                    <STDefinitionListItem v-for="member of members" :key="member.id" icon="user" :label="$t('%16d')" selectable @click="showMember(member.id)">
                        <NameWithThumbnail :name="capitalizeFirstLetter(member.name)" icon="user" :picture="memberPictures.get(member.id)" />
                    </STDefinitionListItem>
                </STDefinitionList>

                <EmailPreviewBox v-if="email && recipient.sentAt" :email="email" :recipient="recipient" />

                <template v-if="email && email.status === EmailStatus.Sent && (!recipient.sentAt || (emailAddresSettings && (emailAddresSettings.markedAsSpam || emailAddresSettings.hardBounce || emailAddresSettings.unsubscribedAll))) && auth.hasPlatformFullAccess()">
                    <hr>
                    <h2>{{ $t('%16X') }}</h2>

                    <STList>
                        <STListItem v-if="emailAddresSettings && (emailAddresSettings.markedAsSpam || emailAddresSettings.hardBounce || emailAddresSettings.unsubscribedAll)" :selectable="true" element-name="button" @click="unblockEmailAddress">
                            <template #left>
                                <STThumbnail size="large" icon="email" variant="error" badge="unlock" badge-variant="error" />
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

                        <STListItem v-if="emailAddresSettings && !(emailAddresSettings.markedAsSpam || emailAddresSettings.hardBounce || emailAddresSettings.unsubscribedAll)">
                            <template #left>
                                <STThumbnail size="large" icon="email" variant="success" badge="success" />
                            </template>
                            <h3 class="style-title-list">
                                {{ $t('%1Gi') }}
                            </h3>
                            <p class="style-description-small">
                                {{ $t('%1Gj') }}
                            </p>
                        </STListItem>

                        <STListItem v-if="!recipient.sentAt && email && email.status === EmailStatus.Sent && (!emailAddresSettings || !(emailAddresSettings.markedAsSpam || emailAddresSettings.hardBounce || emailAddresSettings.unsubscribedAll))" :selectable="true" element-name="button" @click="retrySending">
                            <template #left>
                                <STThumbnail size="large" icon="email" variant="secondary" badge="retry" />
                            </template>
                            <h3 class="style-title-list">
                                {{ $t('%1Gk') }}
                            </h3>
                            <p class="style-description-small">
                                {{ $t('%1Gl') }}
                            </p>

                            <template #right>
                                <Spinner v-if="isRetrying" />
                                <span v-else class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>
                    </STList>
                </template>
            </main>
        </div>
    </LoadingViewTransition>
</template>

<script setup lang="ts">
import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import I18nComponent from '@stamhoofd/frontend-i18n/I18nComponent';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { EmailPreview } from '@stamhoofd/structures';
import { bounceErrorToHuman, EmailAddressSettings, EmailRecipient, EmailStatus, isSoftEmailRecipientError, LimitedFilteredRequest } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, onMounted, ref } from 'vue';
import NameWithThumbnail from '#thumbnails/NameWithThumbnail.vue';
import LoadingViewTransition from '../containers/LoadingViewTransition.vue';
import PromiseView from '../containers/PromiseView.vue';
import { useEmailRecipientsObjectFetcher } from '#fetchers/useEmailRecipientsObjectFetcher.ts';
import { useMembersObjectFetcher } from '#fetchers/useMembersObjectFetcher.ts';
import { useMemberPictures } from '#members/hooks/useMemberPictures.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useBackForward } from '#hooks/useBackForward.ts';
import { useContext } from '#hooks/useContext.ts';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';

import { CenteredMessage } from '../overlays/CenteredMessage';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import EmailPreviewBox from './components/EmailPreviewBox.vue';
import { getFailure, getNotification } from './emailRecipientListRow.ts';

const props = withDefaults(
    defineProps<{
        recipient: EmailRecipient;
        email?: EmailPreview | null;
        getNext?: ((recipient: EmailRecipient) => EmailRecipient) | null;
        getPrevious?: ((recipient: EmailRecipient) => EmailRecipient) | null;
    }>(), {
        email: null,
        getNext: null,
        getPrevious: null,
    },
);
const { hasNext, hasPrevious, goBack, goForward, showBackForward } = useBackForward('recipient', props);
const present = usePresent();

const title = computed(() => Formatter.capitalizeFirstLetter(props.recipient.name ?? '') || props.recipient.email || $t('%1FA'));
const statusTag = computed(() => {
    const notification = getNotification(props.recipient);
    if (notification) {
        return notification;
    }
    const failure = getFailure(props.recipient);
    if (failure) {
        // The reason has its own row
        return { ...failure, label: $t('Niet verzonden') };
    }
    return props.recipient.sentAt ? { label: $t('%1D4'), icon: 'success', variant: 'success' as const } : null;
});
const memberFetcher = useMembersObjectFetcher();

const deduplicatedOf: Ref<EmailRecipient[]> = ref([]);
const fetcher = useEmailRecipientsObjectFetcher();
const loadingDuplicates = ref(false);
const emailAddresSettings = ref<EmailAddressSettings | null>(null);
const loadingEmailAddresSettings = ref(false);
const context = useContext();
const auth = useAuth();
const owner = useRequestOwner();
const isRetrying = ref(false);

async function retrySending() {
    if (isRetrying.value) {
        return;
    }
    if (!await CenteredMessage.confirm({
        title: $t('%1Gm'),
        confirmText: $t('%1Et'),
        description: $t('%1Gn'),
    })) {
        return;
    }
    isRetrying.value = true;
    const toast = new Toast($t('%1Go'), 'spinner');
    toast.setHide(null);
    toast.show();
    try {
        const response = await context.value.getAuthenticatedServerForOrganization(props.email?.organizationId ?? context.value.organization?.id ?? null).request({
            method: 'POST',
            path: '/email-recipients/' + props.recipient.id + '/retry',
            owner,
            shouldRetry: false,
            timeout: 60 * 15 * 1000, // 15 minutes,
            decoder: EmailRecipient as Decoder<EmailRecipient>,
        });
        toast.hide();
        if (response.data.sentAt) {
            Toast.success($t('%1Gp')).show();
        } else {
            Toast.warning($t('%1Gq')).show();
        }

        props.recipient.deepSet(response.data);
    } catch (e) {
        toast.hide();
        Toast.fromError(e).show();
    } finally {
        isRetrying.value = false;
    }
}

const members = computed(() => {
    return [props.recipient, ...deduplicatedOf.value].map(r => r.member).filter(m => !!m);
});
const memberPictures = useMemberPictures(() => members.value.map(m => m.id));
loadDuplicates().catch(reportCaughtException('browser.components.email_recipient_view'));

async function loadDuplicates() {
    if (loadingDuplicates.value) {
        return;
    }
    loadingDuplicates.value = true;
    try {
        const result = await fetcher.fetch(
            new LimitedFilteredRequest({
                filter: {
                    duplicateOfRecipientId: props.recipient.id,
                },
                limit: 100,
            }),
            { shouldRetry: true },
        );
        deduplicatedOf.value = result.results;
    } catch (e) {
        reportBrowserException('browser.components.email_recipient_view', e);
        console.error('Failed to load duplicates', e);
        deduplicatedOf.value = [];
    } finally {
        loadingDuplicates.value = false;
    }
}

onMounted(() => {
    if (auth.hasPlatformFullAccess()) {
        loadEmailAddresSettings().catch(reportCaughtException('browser.components.email_recipient_view'));
    }
});

async function loadEmailAddresSettings() {
    if (loadingEmailAddresSettings.value || emailAddresSettings.value) {
        return;
    }
    loadingEmailAddresSettings.value = true;
    try {
        const response = await context.value.authenticatedIdentityServer.request({
            method: 'GET',
            path: '/email/manage',
            query: {
                email: props.recipient.email,
            },
            owner,
            shouldRetry: true,
            decoder: EmailAddressSettings as Decoder<EmailAddressSettings>,
        });
        emailAddresSettings.value = response.data;
    } catch (e) {
        reportBrowserException('browser.components.email_recipient_view', e);
        console.error('Failed to load email address settings', e);
        emailAddresSettings.value = null;
    } finally {
        loadingEmailAddresSettings.value = false;
    }
}

const isUnblockingEmailAddress = ref(false);

async function unblockEmailAddress() {
    if (isUnblockingEmailAddress.value || !emailAddresSettings.value) {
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
        await context.value.authenticatedIdentityServer.request({
            method: 'POST',
            path: '/email/manage',
            body: {
                email: props.recipient.email,
                markedAsSpam: false,
                hardBounce: false,
                unsubscribedAll: false,
            },
            owner,
            shouldRetry: false,
        });
        emailAddresSettings.value.markedAsSpam = false;
        emailAddresSettings.value.hardBounce = false;
        emailAddresSettings.value.unsubscribedAll = false;

        Toast.success(
            $t('%1Gu', { email: props.recipient.email || '' }),
        ).setIcon('unlock green').show();
    } catch (e) {
        reportBrowserException('browser.components.email_recipient_view', e);
        console.error('Failed to unblock email address', e);
        Toast.fromError(e).show();
    } finally {
        isUnblockingEmailAddress.value = false;
    }
}

async function showMember(memberId: string) {
    const component = new ComponentWithProperties(NavigationController, {
        root: new ComponentWithProperties(PromiseView, {
            promise: async () => {
                const members = await memberFetcher.fetch(new LimitedFilteredRequest({
                    filter: {
                        id: memberId,
                    },
                    limit: 1,
                }));
                if (members.results.length === 0) {
                    Toast.error($t('%yX')).show();
                    throw new Error('Member not found');
                }
                return AsyncComponent(() => import('#members/MemberSegmentedView.vue'), {
                    member: members.results[0],
                });
            },
        }),
    });

    await present({
        components: [component],
        modalDisplayStyle: 'popup',
    });
}

</script>
