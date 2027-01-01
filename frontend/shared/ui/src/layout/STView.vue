<template>
    <div class="st-view" :class="{ 'full-width': width === 'full' }" :style="bottomSheetStyle">
        <STNavigationBar :title="title" :disable-pop="disablePop" :disable-dismiss="disableDismiss">
            <template v-if="$slots['navigation-left']" #left>
                <slot name="navigation-left" />
            </template>
            <template v-if="$slots['navigation-right']" #right>
                <slot name="navigation-right" />
            </template>
            <slot name="navigation-footer" />
        </STNavigationBar>

        <main :class="{ small: width === 'small', fill }">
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
import { provideBottomSheet, useBottomSheet, useBottomSheetViewStyle } from '../overlays/useBottomSheet.ts';

withDefaults(defineProps<{
    /** Shown in the navigation bar (and the browser tab) and as the h1 of the view. */
    title?: string;
    /** Hides the h1 in main, when the view shows its own heading or none at all. The navigation bar still shows the title. */
    hideTitle?: boolean;
    /** small: a narrow column, e.g. for login forms. full: no centered column, e.g. for tables. */
    width?: 'default' | 'small' | 'full';
    /** The content fills the view and scrolls by itself, such as an STStatusGrid. The title stays in place. */
    fill?: boolean;
    disablePop?: boolean;
    disableDismiss?: boolean;
}>(), {
    title: '',
    hideTitle: false,
    width: 'default',
    fill: false,
    disablePop: false,
    disableDismiss: false,
});

const bottomSheetStyle = useBottomSheetViewStyle();
if (useBottomSheet()) {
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

<style scoped lang="scss">
.st-view > main.fill {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding-bottom: 0;
    scrollbar-gutter: auto;
}
</style>
