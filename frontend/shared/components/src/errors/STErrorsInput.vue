<template>
    <div ref="errorElement" :class="{'input-errors': errors.length > 0}" data-testid="input-errors">
        <slot />
        <div>
            <STErrorBox v-for="(error, index) of errors" :key="index" :error="error" />
        </div>
    </div>
</template>

<script setup lang="ts">
import type { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { inject, ref, useTemplateRef, watch } from 'vue';

import { ErrorBox } from './ErrorBox';
import STErrorBox from './STErrorBox.vue';
import { formErrorsKey } from './useErrors';

const props = withDefaults(
    defineProps<{
        errorFields?: string;
        /** Omit to use the nearest form registered with `useErrors()`. Pass a different box to override it, or `null` to disable the fallback. */
        errorBox?: ErrorBox | ErrorBox[] | null;
    }>(),
    {
        errorFields: '',
    });

const errors = ref<SimpleError[]>([]);
const errorsElement = useTemplateRef('errorElement');

const form = inject(formErrorsKey, null);
watch(() => props.errorBox === undefined ? form?.errorBox : props.errorBox, (val) => {
    ErrorBox.sendUpdateEventIfNeeded();
    if (!val) {
        errors.value = [];
        return;
    }
    const arr = Array.isArray(val) ? val : [val];
    if (arr.length === 0) {
        errors.value = [];
        return;
    }
    const newArray: SimpleError[] = [];
    for (const errorBox of arr) {
        if (props.errorFields === '') {
            continue;
        }
        let errorList: SimpleErrors;

        if (props.errorFields === '*') {
            errorList = errorBox.remaining;
        } else {
            errorList = errorBox.forFields(props.errorFields.split(','));
        }

        newArray.push(...errorList.errors);

        // If no input element currently focused
        const el = errorsElement.value as HTMLElement;
        if (!el) {
            continue;
        }
        if (document.activeElement && el?.contains(document.activeElement)) {
            continue;
        }
        ErrorBox.scrollTo(newArray, el);
    }
    errors.value = newArray;
}, { immediate: true });
</script>
