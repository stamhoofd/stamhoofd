<template>
    <label class="st-dropdown">
        <span>{{ label }}</span>
        <span class="input-icon-container right icon arrow-down-small gray">
            <select v-model="model" class="input" :disabled="disabled" @change="syncSelection">
                <slot />
            </select>
        </span>
    </label>
</template>

<script lang="ts" setup>
import { nextTick } from 'vue';

defineProps<{
    label: string;
    disabled?: boolean;
}>();

defineSlots<{
    /** Native option or optgroup elements with string values. */
    default(): any;
}>();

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
    display: block;
    min-width: 0;

    > span {
        display: block;
    }

    > span:first-child {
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
