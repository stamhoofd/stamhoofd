<template>
    <BaseInputBox ref="box" :label="title" :indent="indent" :invalid="errors.length > 0" data-testid="input-errors">
        <template #default="field">
            <slot v-bind="field" />
        </template>
        <template #right>
            <slot name="right" />
        </template>
        <template #errors>
            <STErrorBox v-for="(error, index) of errors" :key="index" :error="error" />
        </template>
    </BaseInputBox>
</template>

<script lang="ts" setup>
// STInputBox of @stamhoofd/ui, with the errors of its fields from an ErrorBox
import BaseInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import { useTemplateRef } from 'vue';

import type { ErrorBox } from '../errors/ErrorBox';
import STErrorBox from '../errors/STErrorBox.vue';
import { useInputErrors } from '../errors/useInputErrors';

const props = withDefaults(defineProps<{
    errorFields?: string;
    /** Omit to use the nearest form registered with `useErrors()`. Pass a different box to override it, or `null` to disable the fallback. */
    errorBox?: ErrorBox | ErrorBox[] | null;
    /** When supplied, use the explicit boxes instead of inheriting from the form. */
    parentErrorBox?: ErrorBox | null;
    indent?: boolean;
    title?: string;
}>(), {
    errorFields: '',
    parentErrorBox: null,
    indent: false,
    title: '',
});

const box = useTemplateRef('box');

const errors = useInputErrors({
    errorFields: () => props.errorFields,
    errorBox: () => {
        if (!props.parentErrorBox) {
            return props.errorBox;
        }
        const own = Array.isArray(props.errorBox) ? props.errorBox : (props.errorBox ? [props.errorBox] : []);
        return [...own, props.parentErrorBox];
    },
    element: () => box.value?.$el as HTMLElement | undefined,
});
</script>

<style lang="scss" scoped>
// Keep spacing for legacy forms that mix lists and fields in the app wrapper.
.st-input-box {
    .st-list + & {
        padding-top: 15px;
    }

    &:has(.st-list):not(:has(.st-card)) {
        padding-bottom: 5px;
    }

    :deep(> h4 + div:not(.without-title) > .st-list:first-child) {
        margin-top: 2px;
    }
}
</style>
