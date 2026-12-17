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
    /** Accessible name via aria-label only. No visible text. Omit for decorative icons. */
    label?: string;
    /** Small (16 px), medium (20 px) or large (24 px, the default). */
    size?: 'small' | 'medium' | 'large';
}>();
</script>

<style scoped>
.st-icon.icon {
    display: inline-flex;
    flex: none;
    width: 1em;
    height: 1em;
    font-size: var(--st-icon-size, 24px);
}

.st-icon.icon[data-size='small'] {
    font-size: 16px;
}

.st-icon.icon[data-size='medium'] {
    font-size: 20px;
}

.st-icon.icon::before {
    font-size: inherit;
}
</style>
