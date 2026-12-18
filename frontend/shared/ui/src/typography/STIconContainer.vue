<template>
    <figure class="style-image-with-icon st-icon-container" :class="variantClasses[variant]">
        <figure>
            <STIcon :name="icon" size="medium" />
        </figure>
        <aside v-if="badge">
            <STIcon :name="badge" size="small" />
        </aside>
    </figure>
</template>

<script setup lang="ts">
import type { IconVariant } from './IconVariant.ts';
import STIcon from './STIcon.vue';

withDefaults(defineProps<{
    /** Icon name from the Stamhoofd icon set. Decorative: the text beside it says what it is. */
    icon: string;
    /** Small icon on the bottom right corner, for a status (`success`) or an action (`add`). */
    badge?: string;
    /** Color for a status or emphasis. `neutral` is gray. */
    variant?: IconVariant | 'neutral';
}>(), {
    badge: undefined,
    variant: 'primary',
});

// The classes of @stamhoofd/scss, so existing styles keep working
const variantClasses = {
    primary: undefined,
    secondary: 'secundary',
    tertiary: 'tertiary',
    success: 'success',
    error: 'error',
    warning: 'warning',
    neutral: 'gray',
} as const;
</script>

<style lang="scss" scoped>
.st-icon-container {
    flex: none;
    margin: 0;
}
</style>
