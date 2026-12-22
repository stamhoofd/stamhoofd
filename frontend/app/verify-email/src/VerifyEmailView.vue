<template>
    <form class="verify-email-view st-view" data-testid="verify-email-view" :data-token="token" @submit.prevent="submit">
        <STNavigationBar>
            <template #right>
                <LoadingButton :loading="retrying">
                    <button class="button text" type="button" @click="retry">
                        <span class="icon retry" />
                        <span>{{ $t('%Y9') }}</span>
                    </button>
                </LoadingButton>
            </template>
        </STNavigationBar>

        <main>
            <img src="@stamhoofd/assets/images/illustrations/email.svg" class="email-illustration">

            <h1 class="style-navigation-title">
                {{ $t('%ZS') }}
            </h1>
            <div><STErrorsDefault :error-box="errorBox" /></div>

            <div class="code-input-container">
                <CodeInput v-model="codeInput" :code-length="codeLength" @complete="submit" />
            </div>

            <p v-if="email" class="style-description-small">
                {{ $t('%ZU', { email }) }}
            </p>
        </main>

        <STToolbar>
            <template #right>
                <LoadingButton :loading="loading">
                    <button class="button primary full" type="submit" data-testid="verify-email-submit">
                        <span>{{ $t('%16p') }}</span>
                        <span class="icon arrow-right" />
                    </button>
                </LoadingButton>
            </template>
        </STToolbar>
    </form>
</template>

<script lang="ts" setup>
import { ComponentWithProperties, NavigationController, usePresent, useShow } from '@stamhoofd/browser-navigation';
import { SimpleError } from '@stamhoofd/common-errors';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent';
import { useFreshAction } from '@stamhoofd/components/auth/useFreshAction';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useAppNavigate } from '@stamhoofd/components/hooks/useAppNavigate';
import { useContext } from '@stamhoofd/components/hooks/useContext';
import CodeInput from '@stamhoofd/components/inputs/CodeInput.vue';
import LoadingButton from '@stamhoofd/components/navigation/LoadingButton.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions';
import STToolbar from '@stamhoofd/components/navigation/STToolbar.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { LoginHelper } from '@stamhoofd/frontend-application/LoginHelper';
import type { MFAChallengeResponse, MFASetupResponse } from '@stamhoofd/structures';
import { AppRoute } from '@stamhoofd/structures';
import { onDeactivated, onMounted, onUnmounted, ref } from 'vue';

const props = withDefaults(
    defineProps<{
        token: string;
        email?: string | null;
        code?: string | null;
    }>(), {
        email: null,
        code: null,
    },
);

const context = useContext();
const runFresh = useFreshAction();
const appNavigate = useAppNavigate();
const show = useShow();

const codeLength = 6;
const codeInput = ref('');
const loading = ref(false);
const retrying = ref(false);
const errorBox = ref<ErrorBox | null>(null);

async function navigateAway() {
    stopTimer();
    const org = context.value.organization;
    if (org) {
        await appNavigate(AppRoute.OrgScopedAuto, { properties: { organization: org }, adjustHistory: false });
    } else {
        await appNavigate(AppRoute.UnscopedAuto, { adjustHistory: false });
    }
}

// Polling for automatic verification (e.g. user clicks link in email in another tab)
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let polling = false;
let pollCount = 0;

async function doPoll() {
    if (polling) return;
    polling = true;
    try {
        const stop = await LoginHelper.pollEmail(context.value, props.token);
        if (stop) {
            await navigateAway();
            return;
        }
    } catch (e) {
        console.error(e);
    }
    pollCount++;
    polling = false;
    if (pollCount > 150) return; // stop after ~12 minutes
    pollTimer = setTimeout(() => void doPoll(), Math.max(pollCount * 1000, 5000));
}

function stopTimer() {
    if (pollTimer) {
        clearTimeout(pollTimer);
        pollTimer = null;
    }
    polling = false;
}

onMounted(async () => {
    if (props.code) {
        // Same cleaning as the code input, so the value matches what the input shows
        codeInput.value = props.code.replace(/\D+/g, '').substring(0, codeLength);
        await submit();
    }
    pollTimer = setTimeout(() => void doPoll(), 10_000);
});
onDeactivated(() => {
    console.log('Deactivated VerifyEmailView');
});
onUnmounted(() => {
    console.log('Unmounted VerifyEmailView');
    stopTimer();
});

async function retry() {
    if (retrying.value) return;
    if (!await CenteredMessage.confirm({
        title: $t('%uk'),
        confirmText: $t('%ul'),
        description: $t('%um'),
    })) return;
    retrying.value = true;
    try {
        const stop = await LoginHelper.retryEmail(context.value, props.token);
        if (stop) {
            await navigateAway();
            return;
        }
        new Toast($t('%un'), $t('%16')).show();
    } catch (e) {
        errorBox.value = new ErrorBox(e as Error);
    }
    retrying.value = false;
}

async function submit() {
    if (loading.value) return;
    if (codeInput.value.length !== codeLength) {
        errorBox.value = new ErrorBox(new SimpleError({
            code: 'invalid_field',
            field: 'code',
            message: 'Incomplete code',
            human: $t('Vul de volledige code van 6 cijfers uit de e-mail in.'),
        }));
        return;
    }
    loading.value = true;
    errorBox.value = null;
    try {
        const result = await LoginHelper.verifyEmail(context.value, codeInput.value, props.token);

        if (result.mfaChallenge || result.mfaSetup) {
            // The email address is verified, but this user needs a second factor before we
            // can sign them in.
            stopTimer();
            await presentMFAFlow(result);
            loading.value = false;
            return;
        }

        Toast.success($t('%1ZH')).setTestId('toast-email-verification-succeeded').show();
        await navigateAway();
    } catch (e) {
        errorBox.value = new ErrorBox(e as Error);
    }
    loading.value = false;
}

async function presentMFAFlow(result: { mfaChallenge?: MFAChallengeResponse; mfaSetup?: MFASetupResponse }) {
    // We opened this flow in a sheet, so we close it again before navigating away.
    const onCompleted = async (navigation: NavigationActions) => {
        Toast.success($t('%1ZH')).setTestId('toast-email-verification-succeeded').show();
        await navigateAway();
    };

    await show({
        components: [
            result.mfaChallenge
                ? AsyncComponent(() => import('@stamhoofd/components/auth/ChooseMFAMethodView.vue'), {
                        mfaChallenge: result.mfaChallenge,
                        onCompleted,
                    })
                : AsyncComponent(() => import('@stamhoofd/components/auth/SetupMFAView.vue'), {
                        setupToken: result.mfaSetup?.setupToken,
                        runFresh,
                        canUsePasskeys: result.mfaSetup?.canUsePasskeys ?? false,
                        onCompleted,
                    }),
        ],
        modalDisplayStyle: 'sheet',
    });
}
</script>

<style lang="scss">
.verify-email-view {
    text-align: center;

    h1 {
        padding-bottom: 20px;
    }

    .code-input-container {
        padding-bottom: 12px;
    }

    .email-illustration {
        width: 60px;
        height: 60px;
        display: block;
        margin: 0 auto;
        margin-bottom: 20px;
    }
}
</style>
