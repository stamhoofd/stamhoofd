<template>
    <div ref="errorElement" class="st-errors-default">
        <template v-for="(error, index) in errors" :key="index">
            <STErrorBox :error="error" />
        </template>
    </div>
</template>

<script setup lang="ts">
import { reportCaughtException } from '#errors/reportCaughtException';
import type { SimpleError } from '@stamhoofd/common-errors';
import { inject, nextTick, ref, useTemplateRef, watch } from 'vue';

import { ErrorBox } from './ErrorBox';
import STErrorBox from './STErrorBox.vue';
import { formErrorsKey } from './useErrors';

const props = defineProps<{
    /** Omit to use the nearest form registered with `useErrors()`. Pass a different box to override it, or `null` to disable the fallback. */
    errorBox?: ErrorBox | null;
}>();

const errors = ref<SimpleError[]>([]);
const errorsElement = useTemplateRef('errorElement');

const form = inject(formErrorsKey, null);
const getErrorBox = () => props.errorBox === undefined ? form?.errorBox : props.errorBox;
watch(getErrorBox, (val) => {
    ErrorBox.sendUpdateEventIfNeeded();

    if (!val) {
        errors.value = [];
        return;
    }
    // Wait for next tick, to prevent a useless rerender of errors that will get removed by other inputs
    nextTick(() => {
        const el = errorsElement.value as HTMLElement;
        if (!el) {
            return;
        }

        if (val !== getErrorBox()) return;
        errors.value = val.remaining.errors;
        ErrorBox.scrollTo(errors.value, el);
    }).catch(reportCaughtException('browser.components.sterrors_default'));
}, { immediate: true });
</script>
