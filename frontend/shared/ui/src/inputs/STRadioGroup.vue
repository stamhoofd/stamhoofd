<template>
    <div class="st-radio-group" role="radiogroup" :aria-label="label">
        <slot />
    </div>
</template>

<script lang="ts" setup>
import { useId } from 'vue';
import { provideRadioGroup } from './useRadioGroup.ts';

defineProps<{
    /** Accessible name of the question, already translated. Set it when no visible title is linked to the group. */
    label?: string;
}>();

defineSlots<{
    /** The STRadio components of one question, each with a visible label. */
    default?(): unknown;
}>();

// One name for all radios, so Tab stops once at the group and the arrow keys move the selection
provideRadioGroup({ name: useId() });
</script>

<style scoped lang="scss">
.st-radio-group {
    display: flex;
    flex-wrap: wrap;
    column-gap: 20px;

    @media (max-width: 550px) {
        flex-direction: column;
        flex-wrap: nowrap;
    }
}
</style>
