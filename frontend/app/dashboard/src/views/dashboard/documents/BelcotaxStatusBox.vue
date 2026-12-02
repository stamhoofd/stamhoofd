<template>
    <div v-if="visible" class="container" data-testid="belcotax-status">
        <p v-if="sending" class="loading-box" data-testid="belcotax-sending">
            <Spinner />
            {{ $t('Bezig met doorsturen naar Belcotax…') }}
        </p>

        <template v-else-if="result">
            <p v-if="result.status === BelcotaxSubmissionStatus.Accepted" class="success-box" data-testid="belcotax-result-accepted">
                {{ document ? $t('Belcotax heeft het attest aanvaard.') : $t('Belcotax heeft de attesten aanvaard.') }}
            </p>
            <p v-else-if="result.status === BelcotaxSubmissionStatus.InProgress" class="info-box" data-testid="belcotax-result-in-progress">
                {{ $t('Belcotax controleert de attesten nog. Dat kan even duren, je hoeft niets meer te doen.') }}
            </p>
            <p v-else-if="result.status === BelcotaxSubmissionStatus.Rejected" class="error-box" data-testid="belcotax-result-rejected">
                {{ result.errorMessage ?? $t('Belcotax heeft de attesten geweigerd.') }}
                {{ $t('We zijn verwittigd en bekijken wat er misliep.') }}
            </p>
            <p v-else class="error-box" data-testid="belcotax-result-failed">
                {{ result.errorMessage ?? $t('Doorsturen naar Belcotax is niet gelukt.') }}
                {{ $t('We proberen het vannacht opnieuw.') }}
            </p>
        </template>

        <template v-if="!sending && isPending">
            <p v-if="document && document.status === DocumentStatus.MissingData" class="error-box" data-testid="belcotax-incomplete">
                {{ $t('Dit attest is onvolledig en kan daarom niet naar Belcotax. Vul de ontbrekende gegevens aan, dan wordt het vannacht automatisch doorgestuurd.') }}
            </p>
            <p v-else-if="sendableCount > 0 || document" class="warning-box with-button" data-testid="belcotax-not-up-to-date">
                <template v-if="document">
                    {{ $t('Belcotax is nog niet up-to-date voor dit attest. Dit gebeurt vannacht automatisch.') }}
                </template>
                <template v-else-if="sendableCount === 1">
                    {{ $t('Belcotax is nog niet up-to-date voor 1 attest. Dit gebeurt vannacht automatisch.') }}
                </template>
                <template v-else>
                    {{ $t('Belcotax is nog niet up-to-date voor {count} attesten. Dit gebeurt vannacht automatisch.', {count: sendableCount.toString()}) }}
                </template>

                <button v-if="canSend" class="button text" type="button" data-testid="belcotax-send-now" @click="sendNow">
                    {{ $t('Nu doorsturen') }}
                </button>
            </p>

            <p v-if="!document && status && status.problemCount > 0" class="error-box" data-testid="belcotax-incomplete">
                <template v-if="status.problemCount === 1">
                    {{ $t('1 attest is onvolledig en kan niet naar Belcotax. Vul de ontbrekende gegevens aan, dan wordt het automatisch doorgestuurd.') }}
                </template>
                <template v-else>
                    {{ $t('{count} attesten zijn onvolledig en kunnen niet naar Belcotax. Vul de ontbrekende gegevens aan, dan worden ze automatisch doorgestuurd.', {count: status.problemCount.toString()}) }}
                </template>
            </p>

            <template v-if="status?.connectionProblem">
                <p v-if="isPlatformConnection" class="error-box" data-testid="belcotax-connection-problem">
                    {{ $t('Het platform is nog niet (of niet meer) gekoppeld met Belcotax. Vraag een beheerder van het platform om dit in orde te brengen.') }}
                </p>
                <p v-else class="error-box with-button" data-testid="belcotax-connection-problem">
                    {{ $t('Je onderneming is nog niet (of niet meer) gekoppeld met Belcotax. Zonder koppeling kunnen we niets doorsturen.') }}
                    <button class="button text" type="button" data-testid="belcotax-open-settings" @click="openSettings">
                        {{ $t('Koppelen') }}
                    </button>
                </p>
            </template>

            <p v-else-if="status?.submissionInProgress && !result" class="info-box" data-testid="belcotax-previous-in-progress">
                {{ $t('Belcotax controleert nog een vorige zending. Daarna kan je opnieuw doorsturen.') }}
            </p>
        </template>
    </div>
</template>

<script lang="ts" setup>
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { usePresent } from '@stamhoofd/browser-navigation';
import { useBelcotaxConnect } from '@stamhoofd/components/belcotax/useBelcotaxConnect.ts';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useFeatureFlagComputed } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { Toast } from '@stamhoofd/components/overlays/Toast.ts';
import Spinner from '@stamhoofd/components/Spinner.vue';
import type { DocumentTemplatePrivate } from '@stamhoofd/structures';
import { Document, DocumentStatus, FiscalOrganiser, LimitedFilteredRequest, PaginatedResponseDecoder } from '@stamhoofd/structures';
import { BelcotaxFeatureFlag } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { BelcotaxSubmission, BelcotaxSubmissionStatus } from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
import { BelcotaxTemplateStatus } from '@stamhoofd/structures/belcotax/BelcotaxTemplateStatus.js';
import { sleep } from '@stamhoofd/utility';
import { computed, onActivated, onMounted, ref, watch } from 'vue';

import { isSentToBelcotax } from './hasDocumentNumbers';

const props = withDefaults(defineProps<{
    template: DocumentTemplatePrivate;
    /**
     * Only about this document instead of the whole template
     */
    document?: Document | null;
}>(), {
    document: null,
});

/**
 * Belcotax decides within seconds for most bulks: wait about a minute before telling it takes longer
 */
const pollDelays = [2_000, 3_000, 5_000, 10_000, 10_000, 15_000, 15_000];

const context = useContext();
const owner = useRequestOwner();
const present = usePresent();
const belcotax = useBelcotaxConnect();
const featureEnabled = useFeatureFlagComputed(BelcotaxFeatureFlag);

const status = ref<BelcotaxTemplateStatus | null>(null);
const result = ref<BelcotaxSubmission | null>(null);
const sending = ref(false);

const enabled = computed(() => featureEnabled.value && isSentToBelcotax(props.template) && props.template.status !== DocumentStatus.Draft);

const isPending = computed(() => {
    if (props.document) {
        return props.document.belcotaxUpToDate === false;
    }
    return (status.value?.pendingCount ?? 0) > 0;
});

const visible = computed(() => enabled.value && (sending.value || result.value !== null || isPending.value));

const sendableCount = computed(() => status.value ? status.value.pendingCount - status.value.problemCount : 0);

const canSend = computed(() => {
    if (!status.value || status.value.connectionProblem || status.value.submissionInProgress || sending.value) {
        return false;
    }
    if (props.document) {
        return props.document.status !== DocumentStatus.MissingData;
    }
    return sendableCount.value > 0;
});

// Without company number, the platform sends the certificates
const isPlatformConnection = computed(() => !FiscalOrganiser.getCompanyNumber(props.template.settings.fieldAnswers));

const templatePath = computed(() => '/organization/document-templates/' + encodeURIComponent(props.template.id) + '/belcotax');

async function loadStatus() {
    if (!enabled.value) {
        status.value = null;
        return;
    }
    // Nothing to show for a document that is up to date
    if (props.document && props.document.belcotaxUpToDate !== false) {
        return;
    }
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: templatePath.value,
            decoder: BelcotaxTemplateStatus as Decoder<BelcotaxTemplateStatus>,
            owner,
            shouldRetry: false,
        });
        status.value = response.data;
    } catch (e) {
        Toast.fromError(e).show();
    }
}

async function reloadDocument() {
    if (!props.document) {
        return;
    }
    const response = await context.value.authenticatedServer.request({
        method: 'GET',
        path: '/organization/documents',
        query: new LimitedFilteredRequest({ filter: { id: props.document.id }, limit: 1, sort: [] }),
        decoder: new PaginatedResponseDecoder(new ArrayDecoder(Document as Decoder<Document>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
        owner,
        shouldRetry: false,
    });
    const document = response.data.results[0];
    if (document) {
        props.document.deepSet(document);
    }
}

async function pollResult(submission: BelcotaxSubmission) {
    let current = submission;
    for (const delay of pollDelays) {
        if (current.status !== BelcotaxSubmissionStatus.InProgress) {
            break;
        }
        await sleep(delay);
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: templatePath.value + '/submissions/' + encodeURIComponent(submission.id),
            decoder: BelcotaxSubmission as Decoder<BelcotaxSubmission>,
            owner,
            shouldRetry: true,
        });
        current = response.data;
    }
    return current;
}

async function sendNow() {
    if (sending.value) {
        return;
    }
    sending.value = true;
    result.value = null;

    try {
        const response = await context.value.authenticatedServer.request({
            method: 'POST',
            path: templatePath.value + '/submit',
            decoder: BelcotaxSubmission as Decoder<BelcotaxSubmission>,
            owner,
            shouldRetry: false,
            timeout: 5 * 60 * 1000,
        });
        result.value = await pollResult(response.data);
    } catch (e) {
        Toast.fromError(e).show();
    }

    try {
        await Promise.all([loadStatus(), reloadDocument()]);
    } catch (e) {
        Toast.fromError(e).show();
    }
    sending.value = false;
}

function openSettings() {
    present({
        components: [AsyncComponent(() => import('../settings/BelcotaxSettingsView.vue'), {})],
        modalDisplayStyle: 'popup',
    }).catch(console.error);
}

// Changes to the template or the document change what Belcotax should have
watch(
    () => [enabled.value, props.template.status, props.template.deletedAt, props.template.updatedAt, props.document?.belcotaxUpToDate, props.document?.status],
    () => {
        if (!sending.value) {
            loadStatus().catch(console.error);
        }
    },
    { immediate: true },
);

// Documents can be edited in a view that was pushed on top of this one
onActivated(() => {
    if (!sending.value) {
        loadStatus().catch(console.error);
    }
});

onMounted(async () => {
    // Back from connecting at FOD Financiën, from the settings popup or from publishing a draft
    if (featureEnabled.value && await belcotax.checkResult() === 'connected') {
        await loadStatus();
    }
});
</script>
