<template>
    <div class="st-dropdown">
        <label :for="id">{{ label }}</label>
        <div class="input-icon-container right icon arrow-down-small gray">
            <select :id="id" v-model="model" class="input" :disabled="disabled" @change="syncSelection">
                <slot />
            </select>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { nextTick, useId } from 'vue';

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

async function syncSelection(event: Event) {
    const select = event.currentTarget as HTMLSelectElement;
    // The parent can reject a change after the browser has selected the option.
    await nextTick();
    if (select.value !== model.value) {
        select.value = model.value;
    }
}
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
