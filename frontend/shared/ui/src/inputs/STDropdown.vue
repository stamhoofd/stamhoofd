<template>
    <div class="st-dropdown">
        <label :for="id">{{ label }}</label>
        <div class="input-icon-container right icon arrow-down-small gray">
            <select :id="id" v-model="model" class="input" :disabled="disabled">
                <slot />
            </select>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { useId } from 'vue';

defineProps<{
    label: string;
    disabled?: boolean;
}>();

defineSlots<{
    /** Native option or optgroup elements with string values. */
    default(): any;
}>();

const id = useId();
const model = defineModel<string>({ required: true });
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-dropdown {
    min-width: 0;

    > label {
        display: block;
        font-size: 14px;
        font-weight: 600;
        line-height: 20px;
        margin-bottom: 6px;
    }

    select.input {
        width: 100%;
        text-overflow: ellipsis;
        @media (max-width: 550px) {
            padding-inline: 8px 26px;
            font-size: 15px;
        }

        &:disabled {
            background: $color-background-shade;
            color: $color-gray-1;
        }
    }
}
</style>
