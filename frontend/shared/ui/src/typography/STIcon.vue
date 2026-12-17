<template>
    <span
        class="icon st-icon"
        :class="name"
        :data-size="size"
        :role="label ? 'img' : undefined"
        :aria-label="label || undefined"
        :aria-hidden="label ? undefined : true"
    />
</template>

<script setup lang="ts">
defineProps<{
    /** Single icon name from the Stamhoofd icon set, e.g. calendar. */
    name: string;
    /** Translated meaning for a standalone icon. Omit beside equivalent text. */
    label?: string;
    /** Small for tags (14 px), medium for inline icons (20 px), large by default (24 px). */
    size?: 'small' | 'medium' | 'large';
}>();
</script>

<style scoped>
.st-icon.icon {
    display: inline-flex;
    flex: none;
    width: 1em;
    height: 1em;
    font-size: 24px;
}

.st-icon.icon[data-size='small'] {
    font-size: 14px;
}

.st-icon.icon[data-size='medium'] {
    font-size: 20px;
}

.st-icon.icon::before {
    font-size: inherit;
}
</style>
