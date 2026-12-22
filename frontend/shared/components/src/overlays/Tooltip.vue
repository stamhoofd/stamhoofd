<template>
    <STTooltip :id="id" class="tooltip" :label="text" :x="x" :y="y" :anchor-height="wrapHeight ?? undefined" />
</template>

<script setup lang="ts">
import { reportCaughtException } from '#errors/reportCaughtException';
import { usePop } from '@stamhoofd/browser-navigation';
import STTooltip from '@stamhoofd/ui/overlays/STTooltip.vue';
import { onBeforeUnmount, onMounted } from 'vue';

/**
 * An STTooltip in the modal stack (`modalDisplayStyle: 'overlay'`), which hides when the user clicks, scrolls or presses Escape.
 * Use the `v-tooltip` directive where possible.
 */

withDefaults(defineProps<{
    /** Id of the tooltip element, for the aria-describedby of the element it belongs to. */
    id?: string;
    text?: string;
    /** @deprecated Tooltips have no icon: the value is ignored. */
    icon?: string | null;
    x?: number;
    y?: number;
    /** Height of the element above y: without room below, the tooltip moves above that element instead of over it. */
    wrapHeight?: number | null;
}>(), {
    id: undefined,
    text: 'No tooltip text set',
    icon: null,
    x: 0,
    y: 0,
    wrapHeight: null,
});

const pop = usePop();

function hide() {
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

function hideOnEscape(event: KeyboardEvent) {
    if (event.key === 'Escape') {
        hide();
    }
}

onMounted(() => {
    document.addEventListener('touchstart', hide, { passive: true });
    document.addEventListener('pointerdown', hide, { passive: true });
    document.addEventListener('wheel', hide, { passive: true });
    document.addEventListener('keydown', hideOnEscape, { passive: true });
});

onBeforeUnmount(() => {
    document.removeEventListener('touchstart', hide);
    document.removeEventListener('pointerdown', hide);
    document.removeEventListener('wheel', hide);
    document.removeEventListener('keydown', hideOnEscape);
});

defineExpose({
    hide,
});
</script>

<style lang="scss">
// The modal stack shows and hides its components with these classes
.tooltip {
    &.show-enter-active,
    &.show-leave-active {
        transition: opacity 0.2s, transform 0.2s;
    }

    &.show-enter-from,
    &.show-leave-to {
        opacity: 0;

        // With reduced motion, tooltips only fade
        @media (prefers-reduced-motion: no-preference) {
            transform: scale(0.8, 0.8);
        }
    }
}
</style>
