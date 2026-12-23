<template>
    <SaveView :loading="loading" :disabled="disabled" :title="title" :save-text="deleteText" :cancel-text="cancelText" :add-extra-cancel="true" save-icon="trash" save-button-class="destructive" data-testid="delete-view" @save="doDelete">
        <h1>{{ title }}</h1>

        <p>{{ description }}</p>

        <STInputBox :title="confirmationTitle" error-fields="confirmationCodeInput">
            <input v-model="confirmationCodeInput" class="input" type="text" :placeholder="confirmationPlaceholder" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
        </STInputBox>

        <hr>

        <STErrorsDefault :error-box="errors.errorBox" />
        <Checkbox v-model="isConfirm">
            {{ checkboxText }}
        </Checkbox>
    </SaveView>
</template>

<script setup lang="ts">
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { usePop } from '@stamhoofd/browser-navigation';
import { computed, ref } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import { useErrors } from '../errors/useErrors';
import { useValidation } from '../errors/useValidation';
import STInputBox from '../inputs/STInputBox.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { NavigationActions } from '../types/NavigationActions';
import { useNavigationActions } from '../types/NavigationActions';

const props
    = defineProps<{
        title: string;
        description: string;
        confirmationTitle: string;
        confirmationPlaceholder: string;
        confirmationCode: string;
        checkboxText: string;
        onDelete: (navigation: NavigationActions) => Promise<boolean>;
    }>();

const pop = usePop();
const errors = useErrors();
const navigationActions = useNavigationActions();

const deleteText = $t('%CJ');
const cancelText = $t('%1Lh');
const confirmationCodeInput = ref('');
const isConfirm = ref(false);
const disabled = computed(() => confirmationCodeInput.value.toLowerCase() !== props.confirmationCode.toLowerCase());
const loading = ref(false);

useValidation(errors.validator, () => {
    const se = new SimpleErrors();

    if (!isConfirm.value) {
        se.addError(new SimpleError({
            code: 'invalid_field',
            message: $t('%12c'),
            field: 'isConfirm',
        }));
    }

    if (se.errors.length > 0) {
        errors.errorBox = new ErrorBox(se);
        return false;
    }

    errors.errorBox = null;
    return true;
});

async function doDelete() {
    if (disabled.value) {
        return;
    }

    loading.value = true;

    try {
        const isValid = await errors.validator.validate();

        if (!isValid) {
            return;
        }

        const isDeleted = await props.onDelete(navigationActions);

        if (isDeleted) {
            await pop();
        }
    } catch (e) {
        Toast.fromError(e).show();
    } finally {
        loading.value = false;
    }
}
</script>
