<template>
    <section
        class="st-section"
        :aria-label="title || undefined"
        :data-title="title ? '' : undefined"
        :data-description="description ? '' : undefined"
    >
        <div v-if="title || description" class="st-section-header">
            <STTitle v-if="title" :level="2">
                {{ title }}
                <template v-if="$slots.actions" #actions>
                    <slot name="actions" />
                </template>
            </STTitle>
            <STSecondaryText v-if="description" :label="description" />
        </div>
        <div v-if="$slots.default" class="st-section-content">
            <slot />
        </div>
    </section>
</template>

<script setup lang="ts">
import STSecondaryText from '../typography/STSecondaryText.vue';
import STTitle from '../typography/STTitle.vue';

withDefaults(defineProps<{
    /** Translated section title. Without it, the section holds the content right below the title of the view. */
    title?: string;
    /** Translated introduction below the title. */
    description?: string;
}>(), {
    title: '',
    description: '',
});

defineSlots<{
    /** The content, spaced 15 px apart. Use components without an outer margin. */
    default(): any;
    /** Buttons to the right of the title. */
    actions?(): any;
}>();
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

// The spacing of h2, p and hr in the main of a view in @stamhoofd/scss
.st-section {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 11px;

    @media (max-width: 600px) {
        gap: 7px;
    }

    &[data-description] {
        gap: 20px;
    }

    // Below the title or description of the view
    &[data-title]:not(:first-child) {
        padding-top: 20px;
    }

    // A line over the full width between two sections
    & + & {
        padding-top: calc(40px + #{$border-width-thin});

        &[data-title] {
            padding-top: calc(60px + #{$border-width-thin});
        }

        &::before {
            content: '';
            position: absolute;
            top: 20px;
            left: calc(-1 * var(--st-horizontal-padding, 40px));
            right: calc(-1 * var(--st-horizontal-padding, 40px));
            height: $border-width-thin;
            background: $color-border;
        }
    }
}

.st-section-header {
    display: flex;
    flex-direction: column;
    gap: 11px;

    @media (max-width: 600px) {
        gap: 7px;
    }
}

.st-section-content {
    display: flex;
    flex-direction: column;
    gap: 15px;
}
</style>
