<template>
    <div class="st-view choose-mfa-method-view" data-testid="choose-mfa-method-view">
        <STNavigationBar :title="title" :step="true" />

        <main>
            <h1>{{ title }}</h1>
            <p>{{ $t('%Zgc') }}</p>

            <STErrorsDefault :error-box="errors.errorBox" />

            <p v-if="passkeyBlockedReason === 'domain'" class="warning-box" data-testid="passkey-domain-warning">
                {{ hasOtherMethods
                    ? $t('%ZiI', { domain: passkeyDomain })
                    : $t('%Zhd', { domain: passkeyDomain }) }}
            </p>
            <p v-else-if="passkeyBlockedReason === 'unsupported'" class="warning-box">
                {{ $t('%ZgO') }}
            </p>

            <STList>
                <STListItem v-if="showPasskey" :selectable="true" data-testid="mfa-choose-passkey" @click.prevent="verifyPasskey">
                    <template #left>
                        <STThumbnail size="large" icon="key" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%Zi0') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%Zht') }}
                    </p>
                    <template #right>
                        <LoadingButton :loading="loading">
                            <span class="icon arrow-right-small" />
                        </LoadingButton>
                    </template>
                </STListItem>

                <STListItem v-if="hasMethod(MFAMethodType.TOTP)" :selectable="true" data-testid="mfa-choose-totp" @click.prevent="chooseTotp">
                    <template #left>
                        <STThumbnail size="large" icon="smartphone" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%ZgY') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%ZhG') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small" />
                    </template>
                </STListItem>

                <STListItem v-if="hasMethod(MFAMethodType.RecoveryCode)" :selectable="true" data-testid="mfa-choose-recovery" @click.prevent="chooseRecovery">
                    <template #left>
                        <STThumbnail size="large" icon="recovery-keys" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%Zhk') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%Zhw') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small" />
                    </template>
                </STListItem>
            </STList>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { useShow } from '@stamhoofd/browser-navigation';
import { LoginHelper } from '@stamhoofd/frontend-application/LoginHelper';
import type { MFAChallengeResponse } from '@stamhoofd/structures';
import { MFAMethodType } from '@stamhoofd/structures';
import { computed, ref } from 'vue';

import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useContext } from '#hooks/useContext.ts';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import LoadingButton from '#navigation/LoadingButton.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import type { NavigationActions } from '#types/NavigationActions.ts';
import { useNavigationActions } from '#types/NavigationActions.ts';
import { getPasskeyDomain, getPasskeyUnavailableReason } from '@stamhoofd/frontend-application/passkeyAvailability.ts';

const props = withDefaults(defineProps<{
    // Set isRefreshing true to indicate that we ask for the CURRENT authenticator, not a new one
    isRefreshing?: boolean;
    mfaChallenge: MFAChallengeResponse;
    // Called after the session holds a fresh token (login completed).
    onCompleted: (navigation: NavigationActions) => void | Promise<void>;
}>(), {
    isRefreshing: false,
});

const $context = useContext();
const errors = useErrors();
const navigationActions = useNavigationActions();
const show = useShow();
const title = computed(() => {
    return props.isRefreshing ? $t('%Zh9') : $t('%ZiA');
});

const loading = ref(false);

function hasMethod(method: MFAMethodType): boolean {
    return props.mfaChallenge.methods.includes(method);
}

/**
 * A passkey is bound to the domain it was created on, so it cannot be used from an
 * organization's own domain or from the app. Say so instead of offering an option that
 * ends in a browser error, and point at what the user can do instead.
 */
const passkeyBlockedReason = computed(() => hasMethod(MFAMethodType.Passkey) ? getPasskeyUnavailableReason() : null);
const showPasskey = computed(() => hasMethod(MFAMethodType.Passkey) && passkeyBlockedReason.value === null);
const hasOtherMethods = computed(() => hasMethod(MFAMethodType.TOTP) || hasMethod(MFAMethodType.RecoveryCode));
const passkeyDomain = getPasskeyDomain();

async function chooseTotp() {
    await show({
        components: [
            AsyncComponent(() => import('./VerifyTOTPView.vue'), {
                mfaToken: props.mfaChallenge.token,
                onCompleted: props.onCompleted,
            }),
        ],
    });
}

async function chooseRecovery() {
    await show({
        components: [
            AsyncComponent(() => import('./VerifyRecoveryCodeView.vue'), {
                mfaToken: props.mfaChallenge.token,
                onCompleted: props.onCompleted,
            }),
        ],
    });
}

async function verifyPasskey() {
    if (loading.value) {
        return;
    }
    loading.value = true;
    errors.errorBox = null;
    try {
        if ((await LoginHelper.verifyMfaPasskey($context.value, props.mfaChallenge.token, props.mfaChallenge.webauthnAuthenticationOptions) === false)) {
            return;
        }
        await props.onCompleted(navigationActions);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        loading.value = false;
    }
}
</script>
