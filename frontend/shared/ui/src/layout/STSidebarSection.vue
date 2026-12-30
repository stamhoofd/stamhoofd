<template>
    <section class="st-sidebar-section" :data-variant="variant" :aria-labelledby="title ? titleId : undefined">
        <header v-if="title" class="st-sidebar-section-header">
            <component :is="`h${level}`" :id="titleId" class="st-sidebar-section-title">
                {{ title }}
            </component>
            <div v-if="$slots.actions" class="st-sidebar-section-actions">
                <slot name="actions" />
            </div>
        </header>
        <div v-if="description" class="st-sidebar-section-description">
            <STSecondaryText :label="description" />
        </div>
        <slot />
    </section>
</template>

<script setup lang="ts">
import { useId } from 'vue';
import STSecondaryText from '../typography/STSecondaryText.vue';

withDefaults(defineProps<{
    /** Omit when the content explains itself, such as a list of checkboxes. The section then has no actions either. */
    title?: string;
    /** Level of the heading: 3 for a part of the section above it, such as the seats of a zone. Looks the same. */
    level?: 2 | 3;
    /** Gray text below the title. */
    description?: string;
    /** `items` for STSidebarItems: the title starts at their icons. `fields` for inputs and text, with a line between two sections. */
    variant?: 'items' | 'fields';
}>(), {
    title: undefined,
    level: 2,
    description: undefined,
    variant: 'items',
});

defineSlots<{
    /** The STSidebarItems or fields of the section. */
    default?(): unknown;
    /** Small icon buttons at the right of the title, for everything in the section. */
    actions?(): unknown;
}>();

const titleId = useId();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-sidebar-section {
    // The horizontal padding of an STSidebarItem
    --st-sidebar-section-padding: 8px;
    --st-sidebar-section-title-gap: 4px;

    // Also with something invisible in between, such as a hidden file input
    & ~ & {
        margin-top: 18px;
    }

    &[data-variant='fields'] {
        --st-sidebar-section-padding: 0px;
        --st-sidebar-section-title-gap: 8px;

        & ~ & {
            margin-top: 14px;
            padding-top: 14px;
            border-top: $border-width-thin solid $color-border;
        }
    }
}

.st-sidebar-section-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 15px;
    padding: 0 var(--st-sidebar-section-padding) var(--st-sidebar-section-title-gap);
}

.st-sidebar-section-title {
    min-width: 0;
    margin: 0;
    padding: 0;
    overflow: hidden;
    color: $color-gray-text;
    font-size: 13px;
    font-weight: $font-weight-semibold;
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.st-sidebar-section-actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: 18px;
    // Higher than the title, which keeps its place with and without actions
    margin: -3px 0;
}

.st-sidebar-section-description {
    padding: 0 var(--st-sidebar-section-padding) 6px;
}
</style>
