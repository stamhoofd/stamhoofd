<template>
    <div ref="errorElement" :class="{'input-errors': errors.length > 0}" data-testid="input-errors">
        <slot />
        <div class="errors-input-list">
            <STErrorBox v-for="(error, index) of errors" :key="index" :error="error" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';

import type { ErrorBox } from './ErrorBox';
import STErrorBox from './STErrorBox.vue';
import { useInputErrors } from './useInputErrors';

const props = withDefaults(
    defineProps<{
        errorFields?: string;
        /** Omit to use the nearest form registered with `useErrors()`. Pass a different box to override it, or `null` to disable the fallback. */
        errorBox?: ErrorBox | ErrorBox[] | null;
    }>(),
    {
        errorFields: '',
    });

const errorsElement = useTemplateRef<HTMLElement>('errorElement');

const errors = useInputErrors({
    errorFields: () => props.errorFields,
    errorBox: () => props.errorBox,
    element: () => errorsElement.value,
});
</script>

<style lang="scss" scoped>
// The padding of the previous error already separates them, like in STInputBox
.errors-input-list > * + * > :deep(.error-box-parent) {
    padding-top: 0;
}
</style>
