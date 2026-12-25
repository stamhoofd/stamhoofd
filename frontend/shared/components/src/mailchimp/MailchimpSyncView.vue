<template>
    <SaveView :title="title" :loading="saving" :disabled="needsConsent && !confirmedConsent" data-testid="mailchimp-sync-view" :action="{ type: 'action', text: $t('%Zw5'), icon: 'sync' }" @save="start">
        <h1>{{ title }}</h1>
        <p v-if="request.full">
            {{ $t('%Zxd') }}
        </p>
        <p v-else-if="request.type === MailchimpSyncType.Orders">
            {{ $t('%ZwS') }}
        </p>
        <p v-else>
            {{ $t('%Zvb') }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <p v-if="isPlatform" class="style-description">
            {{ $t('%Zxp') }}
        </p>
        <p v-else-if="!preview && !errors.errorBox" class="style-description">
            <Spinner />
        </p>

        <STCard v-if="preview" data-testid="mailchimp-sync-preview">
            <STList>
                <STListItem>
                    <template #left>
                        <span class="icon email" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%ZvJ', { count: preview.contacts.toString() }) }}
                    </h3>
                </STListItem>
                <STListItem v-if="preview.withoutConsent">
                    <template #left>
                        <span class="icon warning gray" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%ZxK', { count: preview.withoutConsent.toString() }) }}
                    </h3>
                    <p class="style-description-small">
                        {{ request.full ? $t('%Zx5') : $t('%Zxb') }}
                    </p>
                </STListItem>
                <STListItem v-if="preview.unsubscribed">
                    <template #left>
                        <span class="icon warning gray" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%ZwB', { count: preview.unsubscribed.toString() }) }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%Zx5') }}
                    </p>
                </STListItem>
                <STListItem v-if="preview.blocked">
                    <template #left>
                        <span class="icon warning gray" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%ZxU', { count: preview.blocked.toString() }) }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%Zwv') }}
                    </p>
                </STListItem>
            </STList>
        </STCard>

        <p v-if="request.full" class="info-box">
            {{ $t('%ZvF', { platform: platform.config.name }) }}
        </p>

        <hr>
        <h2>{{ $t('%Zf3') }}</h2>
        <STList>
            <STListItem v-if="needsConsent" :selectable="true" element-name="label" data-testid="mailchimp-confirm-consent">
                <template #left>
                    <Checkbox v-model="confirmedConsent" />
                </template>
                <h3 class="style-title-list">
                    {{ request.type === MailchimpSyncType.Orders ? $t('%Zuy') : $t('%Zu6') }}
                </h3>
                <p class="style-description-small">
                    {{ request.type === MailchimpSyncType.Orders
                        ? $t('%ZvR')
                        : $t('%Zw4') }}
                </p>
            </STListItem>

            <STListItem v-if="request.full" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="archiveRemoved" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%ZwO') }}
                </h3>
                <p class="style-description-small">
                    {{ $t('%Zvx') }}
                </p>
            </STListItem>

            <STListItem :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="doubleOptIn" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%Ztw') }}
                </h3>
                <p class="style-description-small">
                    {{ $t('%ZvM') }}
                </p>
            </STListItem>
        </STList>
    </SaveView>
</template>

<script lang="ts" setup>
import type { Decoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { MailchimpSync } from '@stamhoofd/structures/mailchimp/MailchimpSync.js';
import { MailchimpSyncPreview } from '@stamhoofd/structures/mailchimp/MailchimpSyncPreview.js';
import type { MailchimpSyncRequest } from '@stamhoofd/structures/mailchimp/MailchimpSyncRequest.js';
import { MailchimpSyncType } from '@stamhoofd/structures/mailchimp/MailchimpSyncRequest.js';
import { computed, onMounted, ref } from 'vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useContext } from '#hooks/useContext.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import Checkbox from '#inputs/Checkbox.vue';
import STCard from '#layout/STCard.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import SaveView from '#navigation/SaveView.vue';
import Spinner from '#Spinner.vue';
import { useMailchimpSettings } from './useMailchimp.ts';

const props = withDefaults(defineProps<{
    request: MailchimpSyncRequest;
    onStarted?: ((sync: MailchimpSync) => void) | null;
}>(), {
    onStarted: null,
});

const show = useShow();
const context = useContext();
const owner = useRequestOwner();
const errors = useErrors();
const platform = usePlatform();
const { settings, isPlatform } = useMailchimpSettings();

const preview = ref<MailchimpSyncPreview | null>(null);
const saving = ref(false);
const confirmedConsent = ref(false);
const archiveRemoved = ref(false);
const doubleOptIn = ref(false);

const title = computed(() => props.request.full ? $t('%Zws') : $t('%Zv8'));

// With a newsletter record the consent is recorded per member
const needsConsent = computed(() => props.request.type === MailchimpSyncType.Orders || !settings.value?.newsletterRecordId);

function buildRequest() {
    const request = props.request.clone();
    request.confirmedConsent = confirmedConsent.value;
    request.archiveRemoved = request.full && archiveRemoved.value;
    request.doubleOptIn = doubleOptIn.value;
    return request;
}

onMounted(async () => {
    // The preview loads every member in one request, which takes too long for a whole platform
    if (isPlatform.value) {
        return;
    }
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'POST',
            path: '/mailchimp/syncs/preview',
            body: buildRequest(),
            decoder: MailchimpSyncPreview as Decoder<MailchimpSyncPreview>,
            owner,
            shouldRetry: false,
        });
        preview.value = response.data;
    } catch (e) {
        if (!Request.isAbortError(e)) {
            errors.errorBox = new ErrorBox(e);
        }
    }
});

async function start() {
    if (saving.value) {
        return;
    }
    saving.value = true;
    errors.errorBox = null;
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'POST',
            path: '/mailchimp/syncs',
            body: buildRequest(),
            decoder: MailchimpSync as Decoder<MailchimpSync>,
            owner,
            shouldRetry: false,
        });
        props.onStarted?.(response.data);
        await show({
            components: [AsyncComponent(() => import('./MailchimpSyncResultView.vue'), { initialSync: response.data })],
            replace: 1,
            force: true,
        });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    saving.value = false;
}
</script>
