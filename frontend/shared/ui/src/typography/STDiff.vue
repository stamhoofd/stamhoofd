<template>
    <div class="st-diff">
        <h4>
            {{ label }}
        </h4>
        <p v-for="side of sides" :key="side.tag" class="side" :data-side="side.tag">
            <span class="side-label">{{ side.label }}</span>
            <span class="text">
                <template v-for="(part, index) of side.parts" :key="index">
                    {{ index > 0 ? ' ' : '' }}<component :is="side.tag" v-if="part.changed" class="change">{{ part.text }}</component><template v-else>{{ part.text }}</template>
                </template>
                <template v-if="side.parts.length === 0">/</template>
            </span>
        </p>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import { diffWords } from './diffWords.ts';

const props = defineProps<{
    /** Already translated name of the value. */
    label: string;
    /** The words that are not in `after` are red. */
    before: string;
    /** The words that are not in `before` are green. */
    after: string;
    /** Already translated, says where `before` comes from. The colors alone do not explain it. */
    beforeLabel: string;
    afterLabel: string;
}>();

const sides = computed(() => {
    const parts = diffWords(props.before, props.after);
    return [
        { tag: 'del', label: props.beforeLabel, parts: parts.before },
        { tag: 'ins', label: props.afterLabel, parts: parts.after },
    ];
});
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles';

.st-diff {
    display: grid;
    // The labels of both sides are equally wide, so the texts line up
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 4px 12px;
    text-align: left;

    // Like the label of an STInputBox
    > h4 {
        @extend %style-label;
        grid-column: 1 / -1;
        margin: 0;
    }
}

.side {
    display: grid;
    grid-template-columns: subgrid;
    grid-column: 1 / -1;
    align-items: baseline;
    margin: 0;
    padding: 0;
    color: $color-dark;
    font-size: 14px;
    font-weight: $font-weight-medium;
    line-height: 1.5;
    white-space: normal;
}

.side-label {
    color: $color-gray-text;
    font-size: 13px;
}

.text {
    overflow-wrap: anywhere;
}

.change {
    padding: 2px 4px;
    margin: 0 -2px;
    border-radius: 4px;
    text-decoration: none;
    box-decoration-break: clone;

    [data-side='del'] & {
        background: $color-error-background;
        color: $color-error-dark;
    }

    [data-side='ins'] & {
        background: $color-success-background;
        color: $color-success-dark;
    }
}
</style>
