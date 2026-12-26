<template>
    <header class="st-navigation-bar-container" :class="{collapsed: collaped, negative: !!($slots.default && isValidVnodes($slots.default())), scrolled, 'safe-area-only': safeAreaOnly}" :data-bottom-sheet="bottomSheet ? '' : undefined" :data-bar-style="barStyle">
        <div v-if="!hasLeft && !hasRight && !popup && !safeAreaOnly" class="st-navigation-bar-background" :class="{ scrolled, large }" :style="{height: heightPx}">
            <div ref="inherited-header" class="inherited-header">
                <STInheritComponent name="tabbar-replacement" />
            </div>
        </div>
        <div class="st-navigation-bar" :class="{ scrolled, large, 'show-title': showTitle, negative: !!($slots.default && isValidVnodes($slots.default())), 'safe-area-only': safeAreaOnly}">
            <div v-if="!safeAreaOnly" ref="bar" class="header" :class="{ large, 'show-title': showTitle}" :style="{'grid-template-columns': templateColumns}">
                <div v-if="hasLeft || hasRight" class="left">
                    <GroupedButtons>
                        <STBackButton v-if="canPop && !disablePop" data-testid="close-button" @click="pop()" />
                        <button v-else-if="canDismiss && !disableDismiss && dismissOnLeft" class="button icon close" type="button" data-testid="close-button" @click="dismiss()" />
                        <slot name="left" />
                    </GroupedButtons>
                </div>

                <slot v-if="hasMiddle" name="middle">
                    <h1>
                        {{ title }}
                    </h1>
                </slot>

                <div v-if="hasLeft || hasRight" class="right">
                    <GroupedButtons>
                        <slot name="right" />
                        <button v-if="canDismiss && !disableDismiss && !dismissOnLeft" class="button icon close" type="button" data-testid="close-button" @click="dismiss()" />
                    </GroupedButtons>
                </div>
            </div>
            <div v-if="$slots.default && isValidVnodes($slots.default())" ref="footer" class="footer" :class="{ scrolled }">
                <slot />
            </div>

            <div v-if="isDevelopment && (ComponentWithProperties.debug || HistoryManager.debug)" class="debug-overlay">
                {{ url.getUrl()?.url }} ({{ url.getUrl()?.matched !== url.getUrl()?.url ? url.getUrl()?.matched : '"' }}) {{ url.getQuery() }} @ {{ historyIndex }} (own: {{ component?.ownsHistoryIndex() }})  (focus: {{ focused }})
            </div>
        </div>
    </header>
</template>

<script setup lang="ts">
import { useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import { useNavigationBarStyle } from './navigationBarStyle.ts';
import { ComponentWithProperties, HistoryManager, useCanDismiss, useCanPop, useCurrentComponent, useDismiss, useFocused, usePop, usePopup, useUrl } from '@stamhoofd/browser-navigation';
import type { FunctionalComponent, Ref, VNode } from 'vue';
import { cloneVNode, Comment, computed, Fragment, getCurrentInstance, h, inject, isVNode, normalizeClass, onActivated, onDeactivated, onMounted, ref, useSlots, useTemplateRef, watch } from 'vue';

import { useElementSize } from '#hooks/useElementSize.ts';
import { useParentElement } from '#hooks/useParentElement.ts';
import STButton from '../actions/STButton.vue';
import STInheritComponent from '../containers/STInheritComponent.vue';
import STBackButton from './STBackButton.vue';
import { useBottomSheet } from '../overlays/useBottomSheet.ts';

const slots = useSlots();
const popup = usePopup();
const url = useUrl();
const historyIndex = inject('navigation_historyIndex', null) as Ref<number | undefined> | null;
const scrolled = ref(false);
const component = useCurrentComponent();
const focused = useFocused();

const barElement = useTemplateRef('bar');
const footerElement = useTemplateRef('footer');
const inheritedHeaderElement = useTemplateRef('inherited-header');

const props = withDefaults(defineProps<{
    /** Also updates the navigation URL's title. Place the bar directly before the scrollable main element. */
    title?: string;
    addShadow?: boolean;
    showTitle?: boolean;
    large?: boolean;
    disableDismiss?: boolean;
    disablePop?: boolean;
    /** The view is a step of a flow: only the first step has a close button, on the left. SaveView does this by itself. */
    step?: boolean;
    leftLogo?: boolean;
    /**
     * No bar of its own: only covers the safe area at the top with a background once the view scrolls, e.g. for a bar
     * of a surrounding container that is shown in the safe area of the view
     */
    safeAreaOnly?: boolean;
}>(), {
    addShadow: true,
    showTitle: false,
    large: false,
    disableDismiss: false,
    disablePop: false,
    step: false,
    leftLogo: false,
    safeAreaOnly: false,
    title: '',
});

const scrollElement = ref<HTMLElement | null>(null);

const canDismiss = useCanDismiss();
const canPop = useCanPop();
const dismiss = useDismiss();
const pop = usePop();
const barStyle = useNavigationBarStyle();
const isIOS = useIsIOS();
const bottomSheet = useBottomSheet();
const isDevelopment = import.meta.env.DEV;

// Then it only shows when there is no back button
const dismissOnLeft = computed(() => barStyle === 'android' || props.step);

const hasLeft = computed(() => {
    return (canPop.value && !props.disablePop) || (canDismiss.value && !props.disableDismiss && dismissOnLeft.value) || (!!slots['left'] && isValidVnodes(slots['left']()));
});

const hasRight = computed(() => {
    return (canDismiss.value && !props.disableDismiss && !dismissOnLeft.value) || !!slots['right'];
});

const hasMiddle = computed(() => {
    return !!slots['middle'] || props.title.length > 0;
});

const templateColumns = computed(() => {
    if (hasMiddle.value && (hasLeft.value || hasRight.value)) {
        if (barStyle === 'android' && (canPop.value && (!props.disablePop || hasLeft.value))) {
            return 'auto 1fr auto';
        }
        return '1fr auto 1fr';
    }

    if (!hasMiddle.value) {
        if (props.leftLogo) {
            return '1fr auto';
        }
        return 'auto 1fr';
    }

    return '1fr';
});

// Height
const { height } = useElementSize(barElement);
const { height: footerHeight } = useElementSize(footerElement);
const { height: inheritedHeaderHeight } = useElementSize(inheritedHeaderElement);

const collaped = computed(() => {
    return !hasLeft.value && !hasRight.value;
});

/**
 * Does not include safe area
 */
const heightPx = computed(() => {
    if (props.safeAreaOnly) {
        return '0px';
    }
    if (collaped.value) {
        return Math.max(50, inheritedHeaderHeight.value, footerHeight.value).toFixed(2) + 'px';
    }
    // don't include footer height, as that won't be visible if we did not scroll, so should not be included in padding of main
    return (height.value).toFixed(2) + 'px';
});
const parentElement = useParentElement();

watch([parentElement, heightPx], ([el, h]) => {
    if (el) {
        el?.style.setProperty('--st-navigation-bar-height', h);
    }
}, { immediate: true });

/**
 * The elements a slot renders, without the fragments of v-for, v-if and nested slots, and without their placeholders.
 * The compiler numbers the keys of v-if per parent, so every element gets a key with its path: elements of different
 * fragments would share a key otherwise, and Vue would reuse one for the other.
 */
function flattenVnodes(vnodes: unknown[], path = ''): VNode[] {
    return vnodes.flatMap((child, index) => {
        if (!isVNode(child) || child.type === Comment) {
            return [];
        }
        const key = `${path}/${String(child.key ?? index)}`;
        if (child.type === Fragment) {
            return Array.isArray(child.children) ? flattenVnodes(child.children, key) : [];
        }
        return [cloneVNode(child, { key })];
    });
}

/**
 * An icon button that is not filled: on iOS these are glass, and share a group when they are next to each other. Only
 * knows STButton, plain elements and a component that passes one of them through its default slot: an icon button
 * that another component renders itself (STBackButton) stays apart.
 */
function isGlassIconButton(vnode: VNode): boolean {
    if (vnode.type === STButton) {
        return vnode.props?.variant === 'icon';
    }
    if (typeof vnode.type === 'object') {
        const button = getWrappedButton(vnode);
        return button !== null && isGlassIconButton(button);
    }
    if (vnode.type !== 'button' && vnode.type !== 'a') {
        return false;
    }
    const classes = normalizeClass(vnode.props?.class).split(' ');
    return classes.includes('button') && classes.includes('icon') && !classes.includes('highlight');
}

/**
 * The button inside a component that only wraps one button in its default slot, such as a loading button around a delete
 * button. This assumes the component renders its slot in place.
 */
function getWrappedButton(vnode: VNode): VNode | null {
    const slots = vnode.children;
    if (!slots || typeof slots !== 'object' || Array.isArray(slots) || typeof slots.default !== 'function') {
        return null;
    }
    try {
        const content = flattenVnodes(slots.default());
        return content.length === 1 ? content[0] : null;
    } catch {
        // A slot that needs properties from its component can only be rendered by that component
        return null;
    }
}

/** The close button leaves the view, so it stays apart from the buttons that do something with its content. */
function isCloseButton(vnode: VNode): boolean {
    if (vnode.type === STButton) {
        return vnode.props?.icon === 'close';
    }
    if (typeof vnode.type === 'object') {
        const button = getWrappedButton(vnode);
        return button !== null && isCloseButton(button);
    }
    return normalizeClass(vnode.props?.class).split(' ').includes('close');
}

/**
 * On iOS, icon buttons next to each other share one glass pill: they are wrapped in a group that has the glass and
 * reacts as a whole while one of them is hovered or pressed. A single icon button gets a group too, so it is not
 * mounted again when a button appears next to it. Text buttons, filled buttons and the close button stay apart.
 */
const GroupedButtons: FunctionalComponent = (_, context) => {
    const content = context.slots.default?.() ?? [];
    if (!isIOS) {
        return content;
    }

    const result: VNode[] = [];
    let group: VNode[] = [];
    const endGroup = (key?: string) => {
        if (group.length > 0) {
            // Without a key: the group is reused when its first button changes, and only its buttons move
            result.push(h('div', { class: 'st-navigation-bar-button-group', key }, group));
        }
        group = [];
    };

    for (const button of flattenVnodes(content)) {
        const isClose = isCloseButton(button);
        if (isClose) {
            endGroup();
        }
        if (isGlassIconButton(button)) {
            group.push(button);
            if (isClose) {
                // With a key, so the close button is not mounted again when a button appears next to it
                endGroup(String(button.key));
            }
            continue;
        }
        endGroup();
        result.push(button);
    }
    endGroup();
    return result;
};

// Helps detect empty nodes
function isValidVnodes(vnodes: any) {
    return vnodes.some((child: any) => {
        if (!isVNode(child)) return false;
        if (child.type === Comment) return false;
        if (child.type === Fragment && !isValidVnodes(child.children)) return false;
        return true;
    })
        ? true
        : false;
}

function getScrollElement(element: HTMLElement | null = null): HTMLElement {
    const instance = getCurrentInstance();
    const el = instance?.proxy?.$el as HTMLElement;
    return el?.nextElementSibling as HTMLElement;
}

function addListener() {
    if (scrollElement.value) {
        return;
    }
    scrollElement.value = getScrollElement();

    if (!scrollElement.value) {
        console.error('No scroll element found for STNavigationBar');
        return;
    }

    if (scrollElement.value === document.documentElement) {
        window.addEventListener('scroll', onScroll, { passive: true });
    } else {
        scrollElement.value.addEventListener('scroll', onScroll, { passive: true });
    }
}

function onScroll() {
    if (!scrollElement.value) {
        return;
    }
    const scroll = scrollElement.value.scrollTop;
    if (scroll > Math.max(25, footerHeight.value)) {
        scrolled.value = true;
    } else if (scroll < 20) {
        scrolled.value = false;
    }
}

/**
 * The ResizeObserver reports the height only after the next frame. A NavigationController measures a new view in that
 * frame to animate its own height, so without the height of the bar in --st-navigation-bar-height the view would grow
 * by that height once the animation ends.
 */
function measureNow() {
    // offsetHeight ignores transforms, such as a popup that scales in
    if (barElement.value && height.value === 0) {
        height.value = barElement.value.offsetHeight;
    }
}

onMounted(() => {
    measureNow();
    if (props.title) {
        url.setTitle(props.title);
    }

    // fix for element not yet in dom
    addListener();
    onScroll();
});

onActivated(() => {
    measureNow();
    if (props.title) {
        url.setTitle(props.title);
    }

    // fix for element not yet in dom
    addListener();
    onScroll();
});

onDeactivated(() => {
    if (!scrollElement.value) {
        return;
    }
    if (scrollElement.value === document.documentElement) {
        window.removeEventListener('scroll', onScroll);
    } else {
        scrollElement.value.removeEventListener('scroll', onScroll);
    }
    scrollElement.value = null;
});
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use '@stamhoofd/scss/base/text-styles.scss';

.st-navigation-bar-container {
    position: relative;
    --st-hr-margin: 0px;
    overflow: visible;
    z-index: 200;
    height: 0;

    & + main {
        // This correction increases the top padding of the scroll area, which corrects 'scroll to' behaviour for overlays
        --st-navigation-bar-correction: calc(var(--st-navigation-bar-height, 50px) + var(--current-view-safe-area-top, 0px));
    }

    &.has-sticky-sibling {
        & + main {
            // 1px overlap with sticky sibling
            --st-navigation-bar-correction: calc(var(--st-navigation-bar-height, 50px) - 1px + var(--current-view-safe-area-top, 0px));
        }
    }

    &.transparent {
        > .st-navigation-bar {
            background: transparent;
        }
    }

    &+ main {
        > h1:first-child, > *:first-child > h1:first-child {
            transition: opacity 0.4s;
        }
    }

    // In an STBottomSheet, a bar without buttons only shows the title once the view scrolls, so the title of the view
    // starts just below the handle instead of below an empty bar. The background of the bar then lies over the title,
    // so it lets taps through to buttons next to the title.
    &.collapsed[data-bottom-sheet] {
        & + main {
            --st-navigation-bar-correction: calc(var(--current-view-safe-area-top, 0px) + var(--st-bottom-sheet-content-gap, 0px));
        }

        > .st-navigation-bar-background {
            pointer-events: none;
        }
    }

    // On iOS, the buttons lie next to the handle of the sheet instead of below it, as far from the top as from the side
    &[data-bottom-sheet][data-bar-style='iOS']:not(.collapsed) {
        --st-safe-area-top: 2px;

        > .st-navigation-bar {
            padding-top: var(--st-safe-area-top);
        }

        & + main {
            --st-navigation-bar-correction: calc(var(--st-navigation-bar-height, 50px) + 2px);
        }
    }

    // The title moves into the bar while scrolling (except when there is no bar to show it)
    &.scrolled:not(.safe-area-only) {
        &+ main {
            > h1:first-child, > *:first-child > h1:first-child {
                opacity: 0;
            }
        }
    }
}

.st-navigation-bar-background {
    position: absolute;
    display: grid;
    padding: var(--st-safe-area-top, 0px) var(--navigation-bar-horizontal-padding, var(--st-horizontal-padding, 40px)) 0 var(--navigation-bar-horizontal-padding, var(--st-horizontal-padding, 40px));
    box-sizing: border-box;
    width: 100%;
    height: 50px; // default value
    opacity: 1;
    transition: opacity 0.2s;
    z-index: 201;
    display: grid;

    .inherited-header {
        height: fit-content;
    }

    &.scrolled {
        opacity: 0;
        pointer-events: none;
    }
}

.st-navigation-bar {
    margin: 0;
    padding: var(--st-safe-area-top, 0px) max(var(--navigation-bar-horizontal-padding, var(--st-horizontal-padding, 40px)), var(--st-safe-area-right, 0px)) 0 max(var(--navigation-bar-horizontal-padding, var(--st-horizontal-padding, 40px)), var(--st-safe-area-left, 0px));
    word-break: normal;
    background: transparent;
    z-index: 200;
    position: relative;
    margin-top: -1px;
    pointer-events: none; // Overwritten by children where required

    @media (min-width: 550px) {
        padding-top: max(var(--st-safe-area-top, 0px), 5px);
    }

    &.safe-area-only {
        padding-top: var(--st-safe-area-top, 0px);
    }

    &.large {
        // Force remove 5px top padding
        padding: var(--st-safe-area-top, 0px) max(var(--navigation-bar-horizontal-padding, var(--st-horizontal-padding, 40px)), var(--st-safe-area-right, 0px)) 0 max(var(--navigation-bar-horizontal-padding, var(--st-horizontal-padding, 40px)), var(--st-safe-area-left, 0px));
    }

    .debug-overlay {
        position: absolute;
        left: 0;
        top: 0;
        font-size: 11px;;
    }

    &::before {
        position: absolute;
        left: 0;
        right: 0;
        top: 0;
        bottom: 0;
        content: '';
        background: $color-current-background-shade;
        border-bottom: $border-width-thin solid $color-border-shade;
        transition: opacity 0.3s, transform 0.3s;
        //transform: translateY(-50px);
        z-index: -1;
        opacity: 0;
        pointer-events: none;
    }

    header[data-bar-style='android'] & {
        &::before {
            //box-shadow: 0px 2px 5px $color-shadow;
            border-bottom: none;
            background: $color-current-background;
        }
    }

    body.web-iOS &, body.native-iOS & {
        &::before {
            background: linear-gradient(
                rgba(var(--rgb-current-background, 255), var(--rgb-current-background, 255), var(--rgb-current-background, 255), 1) 0%,
                rgba(var(--rgb-current-background, 255), var(--rgb-current-background, 255), var(--rgb-current-background, 255), 0.95) calc(var(--st-safe-area-top, 0px) + var(--st-navigation-bar-height) * 0.8),
                rgba(var(--rgb-current-background, 255), var(--rgb-current-background, 255), var(--rgb-current-background, 255), 0) 100%
            );
            border-bottom: none;
            bottom: -50px;
        }

        // Disable pointer events on header (transparency)
        > .header {
            pointer-events: none;
        }
    }

    body.web-iOS .st-navigation-bar-container.has-sticky-sibling &, body.native-iOS .st-navigation-bar-container.has-sticky-sibling {
        &::before {
            background: $color-current-background;
            bottom: 0;
        }

        // Enable pointer events on header
        > .header {
            pointer-events: all;
        }
    }

    body.web-iOS .st-navigation-bar-container &, body.native-iOS .st-navigation-bar-container & {
        .st-navigation-bar-button-group {
            transition:
                background-color 0.2s,
                transform 0.2s,
                box-shadow 0.2s,
                opacity 0.2s,
                scale 0.3s cubic-bezier(0.2, 0.9, 0.3, 1.1);

            // A menu grows out of the glass around its button, so that glass is gone until the menu closes
            &:has(.open-context-menu) {
                opacity: 0;

                &:has(> :only-child) {
                    scale: 0.25;
                }
            }
        }
    }

    //&.large::before {
    //    box-shadow: 0px 2px 5px $color-shadow;
    //    border-bottom-color: transparent;
    //}

    &.negative {
        &::before {
            body.web-iOS &, body.native-iOS & {
                background: linear-gradient($color-current-background, rgba(var(--rgb-current-background, 255), var(--rgb-current-background, 255), var(--rgb-current-background, 255), 0.5) 100%);
                backdrop-filter: blur(5px);
                bottom: 0px;
            }
        }
    }

    &.scrolled {
        &::before {
            opacity: 1;
            transform: translateY(0px);
        }

        > .header > h1 {
            opacity: 1;
            //transition: opacity 0.2s 0.2s; // Delay when expanding
        }
    }

    .footer {
        transition: opacity 0.3s, transform 0.3s;
        opacity: 0;
        pointer-events: none;

        // Increase pointer-events area nicely to the sides using the negative margin trick
        padding: 0 max(var(--navigation-bar-horizontal-padding, var(--st-horizontal-padding, 40px)), var(--st-safe-area-right, 0px)) 0 max(var(--navigation-bar-horizontal-padding, var(--st-horizontal-padding, 40px)), var(--st-safe-area-left, 0px));
        margin: 0 calc(-1 * max(var(--navigation-bar-horizontal-padding, var(--st-horizontal-padding, 40px)), var(--st-safe-area-right, 0px))) 0 calc(-1 * max(var(--navigation-bar-horizontal-padding, var(--st-horizontal-padding, 40px)), var(--st-safe-area-left, 0px)));

        &.scrolled {
            opacity: 1;
            transform: translateY(0px);
            pointer-events: all;
        }
    }

    // The hover box of the icon buttons is round, like the other buttons of this bar
    header[data-bar-style='android'] & .button.icon:not(.highlight)::after {
        border-radius: 50%;
    }

    > .header {
        height: 50px;
        pointer-events: all;

        // Without buttons the header only shows the title once the view scrolls. It is higher than the 50px the view
        // reserves for it on Android and iOS, so it would catch taps on the top of the view, such as a button next to the title.
        .st-navigation-bar-container.collapsed & {
            pointer-events: none;
        }

        header[data-bar-style='android'] & {
            height: 60px;
        }

        body.native-iOS &, body.web-iOS & {
            height: 70px;
        }

        &.large {
            height: 80px;
            margin-bottom: 0px;

            header[data-bar-style='android'] & {
                height: 70px;
            }
        }

        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;

        > div {
            display: flex;
            flex-direction: row;
            align-items: center;

            &.left{
                > * {
                    pointer-events: all;
                }

                padding-right: 15px;

                &:empty, &.empty {
                    min-width: 0;
                    + h1 {
                        margin-left: -10px;
                    }
                    padding-right: 0px;;
                }

                display: flex;
                flex-direction: row;

                align-items: center;
                justify-content: flex-start;

                gap: 25px;

                body.web-iOS &, body.native-iOS & {
                    gap: 10px;
                }

                header[data-bar-style='android'] & {
                    &:has(.icon.arrow-back) + h1 {
                        text-align: left;
                    }
                }

            }

            &.right {
                > * {
                    pointer-events: all;
                }

                padding-left: 15px;
                &:empty, &.empty {
                    min-width: 0;
                    padding-left: 0px;;
                }

                justify-content: flex-end;

                display: flex;
                flex-direction: row;

                align-items: center;
                justify-content: flex-end;
                gap: 16px;

                body.web-iOS &, body.native-iOS & {
                    gap: 12px;
                }

                // Icon buttons have no background on Android, and need more room between them
                header[data-bar-style='android'] & {
                    gap: 24px;
                }
            }
        }

        > h1 {
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            opacity: 0;
            transition: opacity 0.2s;
            @extend %style-navigation-bar-title;

            text-align: center;
        }

        &.show-title {
            > h1 {
                opacity: 1;
            }
        }
    }
}
</style>
