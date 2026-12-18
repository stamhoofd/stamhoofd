<template>
    <span class="input-icon-container right icon arrow-down-small gray" :data-size="size" :data-width="width">
        <select v-model="mappedValue" class="input" :autocomplete="autocomplete" :name="name" :disabled="disabled" :aria-label="label" :data-testid="dataTestid" @blur="emit('blur', $event)" @focus="emit('focus', $event)">
            <slot />
        </select>
    </span>
</template>

<script lang="ts" setup>
const model = defineModel<any>();

withDefaults(defineProps<{
    autocomplete?: string;
    name?: string;
    disabled?: boolean;
    /** Accessible name for a dropdown without a visible label, such as in the right slot of a list item. */
    label?: string;
    /** small is 28 px high, for a choice between pills. medium is the height of other inputs. Phones keep a 16 px font so iOS does not zoom. */
    size?: 'small' | 'medium';
    /** full fills the width of the container, also in a flex row. default keeps the current width. */
    width?: 'default' | 'full';
    dataTestid?: string;
}>(), {
    autocomplete: undefined,
    name: undefined,
    disabled: false,
    label: undefined,
    size: 'medium',
    width: 'default',
    dataTestid: undefined,
});

const emit = defineEmits<{
    (e: 'blur', event: Event): void;
    (e: 'focus', event: Event): void;
}>();

const mappedValue = model;
</script>

<style lang="scss" scoped>
.input-icon-container {
    &[data-width='full'] {
        width: 100%;
    }

    // The height of .input in @stamhoofd/scss/components/inputs.scss uses --input-height
    &[data-size='small'] {
        --input-height: 28px;

        &::before {
            right: 6px;
        }

        > select {
            padding: 0 26px 0 10px;
            line-height: normal;
        }
    }
}
</style>
