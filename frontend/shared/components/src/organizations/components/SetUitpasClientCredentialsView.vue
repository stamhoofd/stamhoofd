<template>
    <LoadingViewTransition :loading="isInitialLoading">
        <SaveView :title="$t('%1Cd')" class="edit-sponsor-view" :loading="isSaveLoading" @save="save">
            <h1>
                {{ $t('%1Cd') }}
            </h1>

            <p class="style-description-small">
                {{ $t('%1Ce') }} <a href="https://platform.publiq.be" class="inline-link" target="_blank">{{ $t('%1Cf') }}</a>{{ $t('%1Cg') }}
            </p>

            <STErrorsDefault :error-box="errors.errorBox" />
            <STInputBox error-fields="clientId" :error-box="errors.errorBox" :title="$t('%1Ch')">
                <input ref="firstInput" v-model="clientId" class="input" type="text" autocomplete="off" :placeholder="$t('%1Ci')">
            </STInputBox>

            <PasswordInput v-model="clientSecret" error-fields="clientSecret" :error-box="errors.errorBox" :title="$t('%1Cj')" :placeholder="$t('%1Ck')" autocomplete="off" trimmed :can-reveal-password="clientSecret !== UitpasClientIdAndSecret.placeholderClientSecret" :show-text="$t('%Zdn')" :hide-text="$t('%Zdj')" />
        </SaveView>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { reportBrowserException } from '#errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import { usePop } from '@stamhoofd/browser-navigation';
import { ErrorBox } from '#errors/ErrorBox.ts';
import type { NavigationActions } from '#types/NavigationActions.ts';
import SaveView from '#navigation/SaveView.vue';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import STInputBox from '#inputs/STInputBox.vue';
import PasswordInput from '#inputs/PasswordInput.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useContext } from '#hooks/useContext.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useNavigationActions } from '#types/NavigationActions.ts';
import { useRequiredOrganization } from '#hooks/useOrganization.ts';
import LoadingViewTransition from '#containers/LoadingViewTransition.vue';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { UitpasClientCredentialsStatus, UitpasClientCredentialsStatusHelper, UitpasGetClientIdResponse, UitpasSetClientCredentialsResponse } from '@stamhoofd/structures';
import { UitpasClientIdAndSecret } from '@stamhoofd/structures';
import { computed, ref, onMounted, watch } from 'vue';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';

const errors = useErrors();
const pop = usePop();
const context = useContext();
const owner = useRequestOwner();
const isInitialLoading = ref(true);
const isSaveLoading = ref(false);
const clientId = ref('');
const clientSecret = ref('');
const organization = useRequiredOrganization();
const navigationActions = useNavigationActions();

let originaClientId: string;
let originalClientSecret: string;

const props = withDefaults(
    defineProps<{
        onFixed?: ((navigation: NavigationActions) => Promise<void>) | null;
    }>(),
    {
        onFixed: null,
    },
);

// add watcher to clientId
watch(clientId, (newValue) => {
    if (newValue !== originaClientId && clientSecret.value === UitpasClientIdAndSecret.placeholderClientSecret) {
        clientSecret.value = '';
    }
});

onMounted(async () => {
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/organization/uitpas-client-id',
            owner,
            shouldRetry: true,
            decoder: UitpasGetClientIdResponse as Decoder<UitpasGetClientIdResponse>,
        });
        originaClientId = response.data.clientId;
        clientId.value = response.data.clientId;
        if (clientId.value === '') {
            clientSecret.value = '';
        } else {
            clientSecret.value = UitpasClientIdAndSecret.placeholderClientSecret;
        }
        originalClientSecret = clientSecret.value;
    } catch (e) {
        if (!Request.isAbortError(e)) {
            Toast.fromError(e).show();
        }
    }
    isInitialLoading.value = false;
});

errors.validator.addValidation('clientSecret', () => {
    if (clientSecret.value === '' && (clientId.value !== '' || originaClientId === '')) {
        throw new SimpleError({
            code: 'missing_client_secret',
            message: 'missing client secret',
            human: $t('%1Cl'),
            field: 'clientSecret',
        });
    }
    return true;
});

errors.validator.addValidation('clientId', () => {
    if (clientId.value === '' && (clientSecret.value !== '' || originaClientId === '')) {
        throw new SimpleError({
            code: 'missing_client_id',
            message: 'missing client id',
            human: $t('%1Cm'),
            field: 'clientId',
        });
    }
    return true;
});

async function save() {
    isSaveLoading.value = true;
    if (!await errors.validator.validate()) {
        isSaveLoading.value = false;
        return;
    }
    // validate and store via backend, store new status
    try {
        const cred = new UitpasClientIdAndSecret();
        cred.clientId = clientId.value;
        cred.clientSecret = clientSecret.value;
        const response = await context.value.authenticatedServer.request({
            method: 'POST',
            path: '/organization/uitpas-client-credentials',
            body: cred,
            owner,
            shouldRetry: false,
            decoder: UitpasSetClientCredentialsResponse as Decoder<UitpasSetClientCredentialsResponse>,
        });

        const newStatus = response.data.status;
        organization.value.meta.uitpasClientCredentialsStatus = newStatus;
        const human = response.data.human;
        if (human) {
            const error = new SimpleError({
                code: 'uitpas-client-credentials-error',
                message: 'set-uitpas-credentials-returned-human-message',
                human: human,
            });
            errors.errorBox = new ErrorBox(error);
            isSaveLoading.value = false;
            return; // do not close the modal
        } else {
            if (organization.value) {
                organization.value.meta.uitpasClientCredentialsStatus = newStatus;
            }
            if (props.onFixed && newStatus === UitpasClientCredentialsStatus.Ok) {
                await props.onFixed(navigationActions);
            } else {
                new Toast(UitpasClientCredentialsStatusHelper.getName(newStatus), UitpasClientCredentialsStatusHelper.getIcon(newStatus)).show();
                await pop({ force: true });
            }
            isSaveLoading.value = false;
        }
    } catch (e) {
        reportBrowserException('browser.components.set_uitpas_client_credentials_view', e);
        console.error(e);
        isSaveLoading.value = false;
        if (!Request.isAbortError(e)) {
            errors.errorBox = new ErrorBox(e);
        }
    }
}

const hasChanges = computed(() => {
    if (isInitialLoading.value) {
        return false;
    }
    return clientId.value !== originaClientId || clientSecret.value !== originalClientSecret;
});

const shouldNavigateAway = async () => {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
};

defineExpose({
    shouldNavigateAway,
});
</script>
