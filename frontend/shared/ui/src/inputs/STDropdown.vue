<template>
    <div class="input-icon-container right icon arrow-down-small gray">
        <select v-model="mappedValue" class="input" :autocomplete="autocomplete" :name="name" :disabled="disabled" :aria-label="label" :data-testid="dataTestid" @blur="emit('blur', $event)" @focus="emit('focus', $event)">
            <slot />
        </select>
    </div>
</template>

<script lang="ts" setup>
const model = defineModel<any>();

withDefaults(defineProps<{
    autocomplete?: string;
    name?: string;
    disabled?: boolean;
    /** Accessible name for a dropdown without a visible label, such as in the right slot of a list item. */
    label?: string;
    dataTestid?: string;
}>(), {
    autocomplete: undefined,
    name: undefined,
    disabled: false,
    label: undefined,
    dataTestid: undefined,
});

const emit = defineEmits<{
    (e: 'blur', event: Event): void;
    (e: 'focus', event: Event): void;
}>();

const mappedValue = model;
</script>
