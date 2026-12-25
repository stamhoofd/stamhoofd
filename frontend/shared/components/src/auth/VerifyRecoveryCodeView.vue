<template>
    <SaveView class="verify-recovery-code-view" :title="$t('%ZhI')" :loading="loading" :action="{ type: 'finish', text: $t('%X9') }" data-testid="verify-recovery-code-view" @save="submit">
        <h1>{{ $t('%ZhI') }}</h1>
        <p>{{ $t('%ZgN') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox :title="$t('%ZhI')">
            <input v-model="recoveryCode" class="input" type="text" autocomplete="off" data-testid="mfa-recovery-code" :placeholder="$t('%ZhI')">
        </STInputBox>
    </SaveView>
</template>

<script lang="ts" setup>
import { LoginHelper } from '@stamhoofd/frontend-application/LoginHelper';
import { ref } from 'vue';

import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useContext } from '#hooks/useContext.ts';
import STInputBox from '#inputs/STInputBox.vue';
import SaveView from '#navigation/SaveView.vue';
import type { NavigationActions } from '#types/NavigationActions.ts';
import { useNavigationActions } from '#types/NavigationActions.ts';

const props = defineProps<{
    mfaToken: string;
    onCompleted: (navigation: NavigationActions) => void | Promise<void>;
}>();

const $context = useContext();
const errors = useErrors();
const navigationActions = useNavigationActions();

const recoveryCode = ref('');
const loading = ref(false);

async function submit() {
    if (loading.value) {
        return;
    }
    loading.value = true;
    errors.errorBox = null;
    try {
        await LoginHelper.verifyMfaRecoveryCode($context.value, props.mfaToken, recoveryCode.value);
        await props.onCompleted(navigationActions);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        loading.value = false;
    }
}
</script>
