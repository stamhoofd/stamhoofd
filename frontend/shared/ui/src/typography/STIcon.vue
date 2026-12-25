<template>
    <span
        class="icon st-icon"
        :class="name"
        :data-size="size"
        :data-variant="variant"
        :data-outlined="outlined ? '' : undefined"
        :role="label ? 'img' : undefined"
        :aria-label="label || undefined"
        :aria-hidden="label ? undefined : true"
    />
</template>

<script setup lang="ts">
import type { IconVariant } from './IconVariant.ts';

defineProps<{
    /** Single icon name from the Stamhoofd icon set, e.g. calendar. */
    name: string;
    /** Accessible name via aria-label only. No visible text. Omit for decorative icons. */
    label?: string;
    /** Small (16 px, with the bold glyph of an icon that has one), medium (20 px) or large (24 px, the default). */
    size?: 'small' | 'medium' | 'large';
    /** Color for a status or emphasis. Omit to keep the color of the surrounding text. */
    variant?: IconVariant;
    /** An outline in the background color, for an icon on top of an image or another icon, such as the badge of a thumbnail. */
    outlined?: boolean;
}>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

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

// A second glyph behind the icon draws the outline. The icon font (iconCss.hbs in @stamhoofd/assets) sets its content.
.st-icon.icon[data-outlined] {
    // Keeps the outline above whatever is behind the icon
    isolation: isolate;

    &::before {
        position: absolute;
        line-height: 1;
    }

    &::after {
        z-index: -1;
        color: var(--color-current-background, #{$color-background});
        line-height: 1;
        -webkit-text-stroke: 5px var(--color-current-background, #{$color-background});
    }
}

.st-icon.icon {
    &[data-variant='primary'] { @include color-on-background($color-primary); }
    &[data-variant='secondary'] { @include color-on-background($color-secundary); }
    &[data-variant='tertiary'] { @include color-on-background($color-tertiary); }
    &[data-variant='success'] { @include color-on-background($color-success); }
    &[data-variant='error'] { @include color-on-background($color-error); }
    &[data-variant='warning'] { @include color-on-background($color-warning); }
}
</style>
