<template>
    <div class="st-fact-line" data-secondary-text>
        <template v-for="(fact, index) of facts" :key="index">
            <span v-if="index > 0" class="separator">{{ ' ' }}</span>
            <span class="fact"><span v-if="fact.label" class="label">{{ fact.label + ' ' }}</span>{{ fact.value }}</span>
        </template>
    </div>
</template>

<script setup lang="ts">
defineProps<{
    /** Short, formatted values in order of importance. Give a value that says too little on its own a label. */
    facts: readonly { label?: string; value: string }[];
}>();
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-fact-line {
    color: $color-gray-text;
    font-size: 13px;
    font-weight: 500;
    line-height: 1.5;
    overflow-wrap: anywhere;
}

// Only breaks if it is wider than the row
.fact {
    display: inline-block;
    max-width: 100%;
}

.label {
    color: $color-gray-1;
}

// The dot is the background of a space. A browser drops the space at the end of a line, and the dot with it.
.separator {
    word-spacing: 7px;
    background: radial-gradient(circle at 50% 46%, currentcolor 0.6px, transparent 1.1px) no-repeat;
}
</style>
