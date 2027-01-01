<template>
    <aside v-if="prefix || $slots.prefix" class="style-title-prefix">
        <slot name="prefix">
            {{ prefix }}
        </slot>
    </aside>
    <component :is="tag" v-bind="$attrs" :class="headingClass()">
        <template v-if="hasActions()">
            <div>
                <slot />
                <span v-if="$slots.suffix" class="title-suffix">
                    <slot name="suffix" />
                </span>
            </div>
            <div class="title-actions">
                <slot name="actions" />
            </div>
        </template>
        <template v-else>
            <slot />
            <span v-if="$slots.suffix" class="title-suffix">
                <slot name="suffix" />
            </span>
        </template>
    </component>
</template>

<script setup lang="ts">
import { computed, useSlots } from 'vue';

defineOptions({
    inheritAttrs: false,
});

const props = withDefaults(defineProps<{
    /** 1 for the title of a view, 2 for sections, 3 for subsections. */
    level?: 1 | 2 | 3;
    /** For a smaller section title, use level 3. */
    size?: 'medium' | 'large';
    /** Small text above the title, e.g. the name of the organization or the type of the object. */
    prefix?: string;
    /** For the title of a view that shares a row with buttons, so it is not directly in the view: the same look, without the space below it. */
    inRow?: boolean;
}>(), {
    level: 1,
    size: 'medium',
    prefix: undefined,
    inRow: false,
});

defineSlots<{
    default(): any;
    prefix?(): any;
    /** Shown after the title in a smaller font, e.g. an id or a count. */
    suffix?(): any;
    /** Buttons aligned to the right of the title, centered on its first line. Only for level 2: other levels have no styles for it. */
    actions?(): any;
}>();

const slots = useSlots();
const tag = computed(() => `h${props.level}` as const);
// Slots are not reactive, so this is checked on every render: a parent can add the actions slot later with v-if
function hasActions() {
    return !!slots.actions && props.level === 2;
}

if (slots.actions && props.level !== 2) {
    console.warn('STTitle: the actions slot is only supported for level 2');
}

// Views style headings without a class (`main > h1:not([class])`), so never render an empty class attribute
function headingClass() {
    const classes: string[] = [];
    if (props.size === 'large') {
        classes.push('larger');
    }
    if (props.inRow) {
        classes.push('st-title-in-row');
    }
    if (hasActions()) {
        classes.push('style-with-button');
    }
    return classes.length ? classes : undefined;
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/text-styles' as *;

.st-title-in-row {
    @extend %style-navigation-title;
    padding-bottom: 0;
}

.title-suffix {
    /* A suffix of several words moves to the next line as a whole */
    display: inline-block;
    margin-inline-start: 5px;
}

/* A title with an icon is a flex container: a tag that does not fit moves below the title, instead of making it narrower */
h1:has(.icon):has(> .title-suffix) {
    flex-wrap: wrap;
    /* The styles of a view set a smaller gap with a more specific selector */
    column-gap: 10px !important;
}

/* The gap is the space next to the title, so a tag below the title starts at the left edge */
h1:has(.icon) > .title-suffix {
    flex-shrink: 0;
    max-width: 100%;
    margin-inline-start: 0;
}

/* The actions sit centered on the first line of the title, instead of the raised position of .style-with-button */
.style-with-button > .title-actions:not(:first-child) {
    align-self: flex-start;
    /* The line height of the title styles, for browsers without the lh unit */
    height: 1.3em;
    height: 1lh;
    margin-top: 0;
}
</style>
