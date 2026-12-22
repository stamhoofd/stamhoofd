<template>
    <component
        :is="selectable ? 'button' : 'div'"
        class="st-card"
        :class="{ selectable, disabled }"
        :data-align="align === 'center' ? 'center' : undefined"
        :type="selectable ? 'button' : undefined"
        :disabled="selectable && disabled ? true : undefined"
        @click="emit('click', $event)"
    >
        <div v-if="$slots.left" class="st-card-left">
            <slot name="left" />
        </div>
        <div class="st-card-main">
            <div v-if="title || $slots.title || $slots.right || selectable" class="st-card-header">
                <div class="st-card-heading">
                    <h3 v-if="title || $slots.title" class="st-card-title">
                        <slot name="title">
                            {{ title }}
                        </slot>
                    </h3>
                    <p v-if="description || $slots.description" class="st-card-description">
                        <slot name="description">
                            {{ description }}
                        </slot>
                    </p>
                </div>
                <div v-if="$slots.right || selectable" class="st-card-right">
                    <slot name="right" />
                    <STIcon v-if="selectable" class="st-card-arrow" name="arrow-right-small" />
                </div>
            </div>
            <div v-if="$slots.default" ref="body" class="st-card-body">
                <slot />
            </div>
        </div>
    </component>
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';
import STIcon from '../typography/STIcon.vue';
import { provideCard } from './useCard.ts';

withDefaults(
    defineProps<{
        /** Translated title in the header of the card. */
        title?: string;
        /** Translated text below the title. Only shown in a card with a header: a title, a right slot or `selectable`. */
        description?: string;
        /** The whole card is one button and shows an arrow. Do not put other buttons or inputs in a selectable card. */
        selectable?: boolean;
        /** Fades the card. A selectable card also ignores clicks. */
        disabled?: boolean;
        /** Alignment of the text in the card: center for a card with a single number or statement. */
        align?: 'left' | 'center';
    }>(),
    {
        title: '',
        description: '',
        selectable: false,
        disabled: false,
        align: 'left',
    },
);

defineSlots<{
    /** The content of the card, below the header: a form, text or an STList that runs from border to border. */
    default?(): any;
    /** Before the header and the content, such as an STThumbnail. */
    left?(): any;
    /** Replaces the `title` prop, for a title with more than text. */
    title?(): any;
    /** Replaces the `description` prop, for a description with a link. */
    description?(): any;
    /** At the end of the header, such as a button or a status. In a selectable card it is followed by the arrow. */
    right?(): any;
}>();

const emit = defineEmits<{
    click: [event: MouseEvent];
}>();

// An STList directly in the body adapts its margins to the card
provideCard({
    body: useTemplateRef<HTMLElement>('body'),
});
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.st-card {
    display: flex;
    gap: 15px;
    align-items: flex-start;
    width: 100%;
    box-sizing: border-box;
    text-align: left;
    padding: 15px 20px;
    border: $border-width solid $color-border;
    border-radius: $border-radius;
    --color-current-background: #{$color-background};
    --color-current-background-shade: #{$color-background-shade};
    --color-current-background-shade-darker: #{$color-background-shade-darker};
    background: $color-background;
    color: $color-dark;
    transition: background-color 0.2s, border-color 0.2s;
    @extend %style-input-shadow;

    // Keep hover layers of list rows inside the rounded border
    position: relative;
    isolation: isolate;
    overflow: hidden;

    &.selectable {
        cursor: pointer;

        @media (hover: hover) {
            &:hover {
                background: $color-background-shade;
            }
        }

        &:active {
            background: $color-background-shade-darker;
        }

        // Primary focus ring, like STTableRow and STCheckbox
        &:focus-visible {
            outline: 2px solid $color-primary;
            outline-offset: 2px;
        }
    }

    &.disabled {
        opacity: 0.5;
        cursor: default;
    }

    > .st-card-left {
        flex-shrink: 0;
        padding-top: 2px;
    }

    > .st-card-main {
        flex-grow: 1;
        min-width: 0;
    }

    .st-card-header {
        display: flex;
        gap: 15px;
        align-items: center;
    }

    .st-card-heading {
        flex-grow: 1;
        min-width: 0;
    }

    .st-card-title {
        @extend %style-title-list;
    }

    .st-card-description {
        @extend %style-description-small;
        padding-top: 3px;
    }

    .st-card-right {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        gap: 10px;
    }

    .st-card-arrow {
        color: $color-gray-4;
    }

    .st-card-body {
        // A list directly in the body runs from border to border: STList compensates this padding with its negative
        // margin, and moves closer to the top and bottom border of the card
        --st-horizontal-padding: 20px;
        --st-card-list-margin-top: -10px;

        > p {
            @extend %style-description;
        }

        > .button {
            margin-top: 10px;
        }

        // Parts of a form (e.g. OptionMenuBox) start with a line to separate them from what comes before, which is not needed at the top of the card
        > hr:first-child,
        > .container:first-child > hr:first-child,
        > .st-errors-default:first-child + hr,
        > .st-errors-default:first-child + .container > hr:first-child {
            display: none;

            + h2, + h3, + .container > h2:first-child, + .container > h3:first-child {
                margin-top: 0;
            }
        }
    }

    .st-card-header + .st-card-body {
        padding-top: 10px;
        --st-card-list-margin-top: 0px;
    }

    &[data-align='center'] > .st-card-main {
        text-align: center;
    }
}
</style>
