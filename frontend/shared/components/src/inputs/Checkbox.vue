<template>
    <STCheckbox v-model="model">
        <template v-if="$slots.default" #default>
            <slot />
        </template>
    </STCheckbox>
</template>

<script lang="ts" setup>
import STCheckbox from '@stamhoofd/ui/inputs/STCheckbox.vue';

/** @deprecated Import STCheckbox directly and keep independent controls outside buttons. */
defineOptions({ name: 'Checkbox' });

const model = defineModel<boolean>({ default: false });
</script>

<style scoped lang="scss">
    // Legacy row buttons own focus. Their checkbox labels must still accept pointer clicks.
    button div:deep(> label.checkbox > input),
    button div:deep(> label.checkbox-line > input) {
        display: none;
    }

    button div:deep(> label.checkbox-line) {
        pointer-events: none;
    }
</style>
