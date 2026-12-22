<template>
    <div ref="tooltip" class="st-tooltip" role="tooltip" :style="style">
        {{ label }}
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from 'vue';

const props = defineProps<{
    /** Translated text. */
    label: string;
    /**
     * Where the tooltip starts, in pixels from the left of the window: the left of its element, or the mouse.
     * The tooltip takes its place once, when it shows: it does not follow later changes of its position or text.
     */
    x: number;
    /** Where the tooltip starts, in pixels from the top of the window: the bottom of its element, or just below the mouse. */
    y: number;
    /**
     * Height of the element the tooltip belongs to, which ends at `y`. Without room below, the tooltip then moves
     * above that element instead of over it.
     */
    anchorHeight?: number;
}>();

/** The room that stays free between the tooltip and the edges of the window. */
const viewPadding = 15;

const tooltip = useTemplateRef('tooltip');

// Without a position until it is measured: an offset would already limit the width to the room that is left
const position = ref<{ top?: number; right?: number; bottom?: number; left?: number; width?: number; height?: number; origin: string }>({
    origin: '0% 0%',
});

const pixels = (value: number | undefined) => value === undefined ? undefined : value + 'px';

const style = computed(() => ({
    top: pixels(position.value.top),
    right: pixels(position.value.right),
    bottom: pixels(position.value.bottom),
    left: pixels(position.value.left),
    width: pixels(position.value.width),
    height: pixels(position.value.height),
    transformOrigin: position.value.origin,
}));

onMounted(() => {
    const element = tooltip.value!;
    const windowWidth = window.innerWidth;
    const windowHeight = window.innerHeight;
    const maxWidth = windowWidth - viewPadding * 2;
    const maxHeight = windowHeight - viewPadding * 2;

    const result: typeof position.value = { origin: '' };

    let width = element.offsetWidth;
    if (width > maxWidth) {
        width = result.width = maxWidth;
    }
    let height = element.offsetHeight;
    if (height > maxHeight) {
        height = result.height = maxHeight;
    }

    // Without room on the right, the tooltip moves left until it fits
    if (width > windowWidth - viewPadding - props.x) {
        result.right = viewPadding;
    } else {
        result.left = Math.max(props.x, viewPadding);
    }

    // Without room below, the tooltip moves above its element, or up until it fits
    let y = props.y;
    if (height > windowHeight - viewPadding - props.y) {
        if (props.anchorHeight !== undefined) {
            y -= props.anchorHeight;
            result.bottom = Math.max(Math.min(windowHeight - y, windowHeight - viewPadding - height), viewPadding);
        } else {
            result.bottom = viewPadding;
        }
    } else {
        result.top = Math.max(props.y, viewPadding);
    }

    // The tooltip grows out of the point it belongs to
    const left = result.left ?? windowWidth - result.right! - width;
    const top = result.top ?? windowHeight - result.bottom! - height;
    result.origin = ((props.x - left) / width * 100).toFixed(2) + '% ' + ((y - top) / height * 100).toFixed(2) + '%';

    position.value = result;
});
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles';

.st-tooltip {
    position: fixed;
    z-index: 10000;
    box-sizing: border-box;
    max-width: 350px;
    padding: 10px 15px;
    border: $border-width-thin solid $color-border-shade;
    border-radius: $border-radius-modals;
    background: $color-background-shade-darker;
    color: $color-dark;
    line-height: 1.5;
    overflow-wrap: break-word;
    pointer-events: none;
    @extend %style-context-menu-item;
    @extend %style-overlay-shadow;

    --color-current-background: #{$color-background-shade-darker};
    --color-current-background-shade: #{$color-background-shade-darker-darker};
    --color-current-background-shade-darker: #{$color-border};
}
</style>
