<template>
    <div class="st-view" :class="{ 'full-width': width === 'full' }" :data-size-to-content="bottomSheet?.sizeView ? '' : undefined">
        <STNavigationBar :title="title" :disable-pop="disablePop" :disable-dismiss="disableDismiss">
            <template v-if="$slots['navigation-left']" #left>
                <slot name="navigation-left" />
            </template>
            <template v-if="$slots['navigation-right']" #right>
                <slot name="navigation-right" />
            </template>
            <slot name="navigation-footer" />
        </STNavigationBar>

        <main :class="{ small: width === 'small' }">
            <slot name="title">
                <STTitle v-if="title && !hideTitle">
                    {{ title }}
                </STTitle>
            </slot>
            <slot />
        </main>

        <STToolbar v-if="$slots['toolbar-right']">
            <template #right>
                <slot name="toolbar-right" />
            </template>
        </STToolbar>
    </div>
</template>

<script setup lang="ts">
import STNavigationBar from '../navigation/STNavigationBar.vue';
import STToolbar from '../navigation/STToolbar.vue';
import STTitle from '../typography/STTitle.vue';
import { provideBottomSheet, useBottomSheet } from '../overlays/useBottomSheet.ts';

withDefaults(defineProps<{
    /** Shown in the navigation bar (and the browser tab) and as the h1 of the view. */
    title?: string;
    /** Hides the h1 in main, when the view shows its own heading or none at all. The navigation bar still shows the title. */
    hideTitle?: boolean;
    /** small: a narrow column, e.g. for login forms. full: no centered column, e.g. for tables. */
    width?: 'default' | 'small' | 'full';
    disablePop?: boolean;
    disableDismiss?: boolean;
}>(), {
    title: '',
    hideTitle: false,
    width: 'default',
    disablePop: false,
    disableDismiss: false,
});

const bottomSheet = useBottomSheet();
if (bottomSheet) {
    // Views inside this view keep their own size
    provideBottomSheet({ sizeView: false });
}

defineSlots<{
    'default'(): any;
    /** Replaces the default h1, e.g. to add a prefix or suffix with STTitle. */
    'title'?(): any;
    'navigation-left'?(): any;
    /** Buttons in the navigation bar. Add the `navigation` class to buttons here. */
    'navigation-right'?(): any;
    /** Sticky content below the navigation bar, shown once the view scrolls (e.g. a search bar). */
    'navigation-footer'?(): any;
    /** Primary actions at the bottom of the view. */
    'toolbar-right'?(): any;
}>();
</script>

<style lang="scss" scoped>
// The outermost view in an STBottomSheet is as high as its content, up to the room the sheet has, like in a sheet on
// desktop (.modal-dynamic-size in @stamhoofd/scss). Its main element scrolls.
.st-view[data-size-to-content] {
    height: auto;
    min-height: 0;
    max-height: calc(var(--vh) * 100);
    contain: content;
}
</style>
