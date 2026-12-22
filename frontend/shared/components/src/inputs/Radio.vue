<template>
    <STRadio v-bind="props" v-model="model">
        <template v-if="$slots.default" #default>
            <slot />
        </template>
    </STRadio>
</template>

<script lang="ts" setup>
import STRadio from '@stamhoofd/ui/inputs/STRadio.vue';

/** @deprecated Import STRadio directly: it checks that `value` has the type of the model. */
defineOptions({ name: 'Radio' });

// Existing views bind values that are wider or narrower than their model
const model = defineModel<any>();

const props = withDefaults(defineProps<{
    name?: string;
    autocomplete?: string;
    value?: any;
    id?: any;
    disabled?: boolean;
}>(), {
    name: undefined,
    autocomplete: undefined,
    value: '',
    id: undefined,
    disabled: false,
});
</script>
