<template>
    <p v-if="prefix" class="style-title-prefix-list">
        {{ prefix }}
    </p>
    <component :is="tag" v-bind="$attrs" class="style-title-list st-list-item-title" :class="{ smaller: size === 'small', larger: size === 'large', bolder: bold, flex: !!$slots.left || !!$slots.suffix }">
        <template v-if="$slots.left || $slots.suffix">
            <slot name="left" />
            <span>{{ title }}<span v-if="suffix && !$slots.suffix" class="title-suffix">{{ suffix }}</span></span>
            <span v-if="$slots.suffix" class="st-list-item-title-suffix">
                <slot name="suffix" />
            </span>
        </template>
        <template v-else>
            {{ title }}<span v-if="suffix" class="title-suffix">{{ suffix }}</span>
        </template>
    </component>
</template>

<script setup lang="ts">
import { computed } from 'vue';

defineOptions({
    inheritAttrs: false,
});

const props = withDefaults(defineProps<{
    /** Already translated. Wraps over several lines when it is too long. */
    title: string;
    /** Small uppercase text above the title, such as the organization or the type of the row. */
    prefix?: string;
    /** Secondary text immediately following the title, such as a period or an id. */
    suffix?: string;
    /** Heading level: 3 below a section title (the default), 2 for a list directly below the title of the view, 4 for a list inside a row. */
    level?: 2 | 3 | 4;
    /** Large for rows that stand on their own, such as an activity with a cover photo. Small for a list inside a row, such as in a small STCard. */
    size?: 'small' | 'medium' | 'large';
    /** Emphasises the row among its neighbours, such as an unread notification. */
    bold?: boolean;
}>(), {
    prefix: undefined,
    suffix: undefined,
    level: 3,
    size: 'medium',
    bold: false,
});

defineSlots<{
    /** A medium STThumbnail before the title, for a row without room for the left slot of the STListItem, such as on a phone. */
    left?(): any;
    /** A tag next to the title, such as an STTag with a status. It keeps its width while a long title wraps beside it. Replaces the suffix prop. */
    suffix?(): any;
}>();

const tag = computed(() => `h${props.level}` as const);
</script>

<style scoped lang="scss">
.title-suffix {
    margin-inline-start: 5px;
}

// The tag keeps its width, and moves below the title when both don't fit on one line
.st-list-item-title-suffix {
    display: flex;
    flex-shrink: 0;
    max-width: 100%;
}

// The space the legacy `.style-title-list + p` rule adds above a description. A <p> below the title still gets it
// from that rule, so only add it for other content, such as STSecondaryText.
.st-list-item-title:not(:last-child):not(:has(+ p)) {
    padding-bottom: 3px;

    &.larger {
        padding-bottom: 5px;

        @media (max-width: 400px) {
            padding-bottom: 3px;
        }
    }
}
</style>
