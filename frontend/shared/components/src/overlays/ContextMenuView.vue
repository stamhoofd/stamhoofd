<template>
    <div ref="containerEl" class="context-menu-container" :class="{ hasParent: !!parentMenu, disableDismiss: !autoDismiss, replaced: isReplaced, back: isGoingBack }" @click="pop()" @contextmenu.prevent>
        <div
            ref="context"
            class="context-menu"
            :class="[usedXPlacement, usedYPlacement, platform, { submenu: isIOS && !!parentMenu, 'has-submenu': isIOS && !!childMenu }]"
            :style="{ ...platformVariables, transformOrigin, top: top !== null ? top + 'px' : undefined, left: left !== null ? (left + 'px') : undefined, right: right !== null ? (right + 'px') : undefined, bottom: bottom !== null ? (bottom + 'px') : undefined, width: usedPreferredWidth !== null ? (usedPreferredWidth + 'px') : undefined, height: usedPreferredHeight !== null ? (usedPreferredHeight + 'px') : undefined }"
            @click.stop="onClickMenu"
        >
            <div v-if="STAMHOOFD.environment === 'development' && (ComponentWithProperties.debug || HistoryManager.debug)" class="debug-overlay">
                {{ url.getUrl() }} {{ url.getQuery() }} @ {{ historyIndex }} (own: {{ component?.ownsHistoryIndex() }}) (focus: {{ focused }})
            </div>
            <div class="context-menu-content" :class="{ scrollable: usedPreferredHeight !== null }">
                <template v-if="header && platform">
                    <button v-if="isIOS && parentMenu" type="button" class="context-menu-header" @click.stop="goBack">
                        <span v-if="header.icon || header.indented" :class="['icon', header.icon]" />
                        <span>{{ header.title }}</span>
                        <span class="icon arrow-down-small" />
                    </button>
                    <p v-else class="context-menu-header">
                        {{ header.title }}
                    </p>
                    <ContextMenuLine v-if="isIOS" />
                </template>
                <slot />
            </div>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '#errors/reportCaughtException';
import type { MenuAnchor } from '@stamhoofd/ui/overlays/placeMenu.ts';
import { placeMenu } from '@stamhoofd/ui/overlays/placeMenu.ts';
import { useIsAndroid, useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import { ComponentWithProperties, HistoryManager, useCurrentComponent, useFocused, usePop, useUrl } from '@stamhoofd/browser-navigation';
import { computed, inject, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, useTemplateRef } from 'vue';
import type { Ref } from 'vue';

import { ViewportHelper } from '../ViewportHelper';
import type { ContextMenuHeader, ContextMenuItemApi } from './ContextMenuItemView.vue';
import ContextMenuLine from './ContextMenuLine.vue';

/**
 * The public surface a parent ContextMenuView exposes to its child menus.
 */
interface ParentMenuApi {
    pop: (popParents?: boolean) => Promise<void>;
    popChildMenu: () => Promise<void>;
    isPopped: boolean;
    el: HTMLElement | null;
}

function triangleContains(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, x: number, y: number) {
    const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

    return det * ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) >= 0
        && det * ((cx - bx) * (y - by) - (cy - by) * (x - bx)) >= 0
        && det * ((ax - cx) * (y - cy) - (ay - cy) * (x - cx)) >= 0;
}

defineOptions({
    inheritAttrs: false,
});
const url = useUrl();
const historyIndex = inject('navigation_historyIndex', null) as Ref<number | undefined> | null;
const component = useCurrentComponent();
const focused = useFocused();

if (component) {
    // We can have focus. This prevents underlying views to handle on e.g. ESC key
    component.forceCanHaveFocus.value = true;
}

const props = withDefaults(defineProps<{
    x?: number;
    preferredWidth?: number | null;
    y?: number;
    xPlacement?: 'right' | 'left';
    yPlacement?: 'bottom' | 'top';
    parentMenu?: ParentMenuApi | null;
    /**
     * In case a placement is not possible, instead of just swapping xPlacement, also affect the x position first with the wrapWidth (needed for e.g. context menu's)
     */
    wrapWidth?: number | null;
    /**
     * In case a placement is not possible, instead of just swapping xPlacement, also affect the x position first with the wrapHeight (needed for e.g. context menu's)
     */
    wrapHeight?: number | null;
    autoDismiss?: boolean;
    /**
     * The button that opened the menu, or its bounds. On iOS and Android the menu is placed at this button and unfolds from it.
     * Without it, the menu unfolds from x and y.
     */
    anchor?: HTMLElement | MenuAnchor | null;
    /** The item that opened this submenu, shown above it on iOS and Android. */
    header?: ContextMenuHeader | null;
    /** Keeps the anchor visible on iOS, where a menu normally opens over its button. For an input that stays in use. */
    keepAnchorVisible?: boolean;
}>(), {
    x: 0,
    preferredWidth: null,
    y: 0,
    xPlacement: 'right',
    yPlacement: 'bottom',
    parentMenu: null,
    wrapWidth: null,
    wrapHeight: null,
    autoDismiss: true,
    anchor: null,
    header: null,
    keepAnchorVisible: false,
});

const isIOS = useIsIOS();
const isAndroid = useIsAndroid();
const platform = computed(() => isIOS ? 'ios' : (isAndroid ? 'android' : null));
const platformVariables = ref<Record<string, string>>({});
// The submenu takes the place of this menu, so it fades out instead of going back to its button
const isReplaced = ref(false);
// Only this submenu closes: it folds back into the item that opened it
const isGoingBack = ref(false);
const originButton = computed(() => props.anchor instanceof HTMLElement ? props.anchor : null);

const parentPop = usePop();

const containerEl = useTemplateRef<HTMLElement>('containerEl');
const context = useTemplateRef<HTMLElement>('context');

const usedPreferredHeight = ref<number | null>(null);
const usedPreferredWidth = ref<number | null>(props.preferredWidth);
const hide = ref(false);

const top = ref<number | null>(null);
const left = ref<number | null>(null);
const right = ref<number | null>(null);
const bottom = ref<number | null>(null);

const transformOrigin = ref('0 0');

const usedXPlacement = ref<'right' | 'left'>(props.xPlacement);
const usedYPlacement = ref<'bottom' | 'top'>(props.yPlacement);

const isPopped = ref(false);
const childMenu = ref<ComponentWithProperties | null>(null);

let disableHoverChildMenus = false;
let currentlyHoveredItem: ContextMenuItemApi | null = null;

// When we hover an item that has a child menu, we need to cancel other hovers if the mouse moves to the child menu
let ignoreHover = false;
let ignoreHoverItem: ContextMenuItemApi | null = null;
let ignoreHoverTimeout: ReturnType<typeof setTimeout> | null = null;
let ignoreHoverTriangle: { p1: { x: number; y: number }; p2: { x: number; y: number }; p3: { x: number; y: number } } | null = null;
let hoverTimeout: ReturnType<typeof setTimeout> | null = null;

onMounted(() => {
    // Calculate position
    let width = context.value!.offsetWidth;
    let height = context.value!.offsetHeight;

    const win = window,
        doc = document,
        docElem = doc.documentElement,
        body = doc.getElementsByTagName('body')[0],
        clientWidth = win.innerWidth || docElem.clientWidth || body.clientWidth,
        clientHeight = win.innerHeight || docElem.clientHeight || body.clientHeight;

    // The margin that Material 3 keeps
    const viewPadding = isAndroid ? 8 : 15;
    const viewPaddingBottom = Math.max(clientHeight < 900 ? 5 : 15, ViewportHelper.getBottomPadding());
    const safeAreaTop = parseFloat(getComputedStyle(body).getPropertyValue('--st-safe-area-top')) || 0;
    const viewPaddingTop = Math.max(clientHeight < 900 ? 5 : 15, safeAreaTop);

    if (width > clientWidth - viewPadding * 2) {
        usedPreferredWidth.value = clientWidth - viewPadding * 2;
        width = usedPreferredWidth.value;
    }

    if (height > clientHeight - viewPaddingTop - viewPaddingBottom) {
        usedPreferredHeight.value = clientHeight - viewPaddingTop - viewPaddingBottom;
        height = usedPreferredHeight.value;
    }

    if (platform.value || width > clientWidth / 2) {
        // Screen is too small to fit multiple context menus. iOS and Android never show them next to each other.
        disableHoverChildMenus = true;
    }

    if (platform.value) {
        const anchor = props.anchor instanceof HTMLElement ? props.anchor.getBoundingClientRect() : props.anchor;
        const placement = placeMenu({
            coversAnchor: isIOS && !props.keepAnchorVisible,
            anchor: anchor ?? { left: props.x, top: props.y, width: 0, height: 0 },
            menu: { width, height },
            viewport: { width: clientWidth, height: clientHeight },
            margin: { horizontal: viewPadding, top: viewPaddingTop, bottom: viewPaddingBottom },
        });
        left.value = placement.left;
        top.value = placement.top;
        platformVariables.value = placement.variables;
    } else {
        let usedX = props.x;

        if (props.xPlacement === 'right') {
            left.value = props.x;

            // If the remaining space is too small, we need to wrap
            if (width > clientWidth - viewPadding - props.x) {
                left.value = null;
                usedXPlacement.value = 'left';

                if (props.wrapWidth !== null) {
                    // Wrap instead of sticking to right
                    usedX = usedX - props.wrapWidth;
                    right.value = Math.min(clientWidth - usedX, clientWidth - viewPadding - width);

                    if (right.value < viewPadding) {
                        right.value = viewPadding;
                    }
                } else {
                    right.value = viewPadding;
                }
            } else {
                if (left.value < viewPadding) {
                    left.value = viewPadding;
                }
            }
            // - Math.max(0, width - (clientWidth - viewPadding - usedX);
        } else {
            right.value = Math.min(clientWidth - usedX, clientWidth - viewPadding - width);

            if (right.value < viewPadding) {
                right.value = viewPadding;
            }
        }

        let usedY = props.y;

        if (props.yPlacement === 'bottom') {
            top.value = props.y;// - Math.max(0, height - (clientHeight - viewPadding - props.y)); // remove border

            // If the remaining space is too small, we need to wrap
            if (height > clientHeight - viewPaddingBottom - props.y) {
                top.value = null;
                usedYPlacement.value = 'top';

                if (props.wrapHeight !== null && height <= usedY - props.wrapHeight - viewPaddingTop) {
                    // Wrap instead of sticking to bottom
                    usedY = usedY - props.wrapHeight;
                    bottom.value = Math.min(clientHeight - usedY, clientHeight - viewPaddingTop - height);

                    if (bottom.value < viewPaddingBottom) {
                        bottom.value = viewPaddingBottom;
                    }
                } else {
                    bottom.value = viewPaddingBottom;
                }
            } else {
                if (top.value < viewPaddingTop) {
                    top.value = viewPaddingTop;
                }
            }
        } else {
            bottom.value = Math.min(clientHeight - usedY, clientHeight - viewPaddingTop - height); // remove border

            if (bottom.value < viewPaddingBottom) {
                bottom.value = viewPaddingBottom;
            }
        }

        const objLeft = left.value ? left.value : (clientWidth - right.value! - width);
        const xTransform = ((usedX - objLeft) / width * 100).toFixed(2);

        const objTop = top.value ? top.value : (clientHeight - bottom.value! - height);
        const yTransform = ((usedY - objTop) / height * 100).toFixed(2);

        transformOrigin.value = xTransform + '% ' + yTransform + '%';
    }

    originButton.value?.classList.add('open-context-menu');

    if (isPopped.value || props.parentMenu?.isPopped || (props.parentMenu && (!props.parentMenu.el || !props.parentMenu.el.isConnected))) {
        // Pop was dismissed before we could mount this context menu
        console.error('Context menu lost its parent menu during mounting');
        pop(false).catch(reportCaughtException('browser.navigation.pop'));
    }
});

onBeforeUnmount(() => {
    if (!isReplaced.value) {
        originButton.value?.classList.remove('open-context-menu');
    }
    popChildMenu().catch(reportCaughtException('browser.components.context_menu_view'));
});

async function popChildMenu(goesBack = false) {
    if (childMenu.value) {
        const instance = childMenu.value.componentInstance() as any;

        if (instance) {
            console.log('Pop child menu');
            await instance.pop(false, goesBack);
        } else (
            console.warn('Missing instance for childMenu')
        );
    }
    childMenu.value = null;
}

function delayHover(ms: number) {
    ignoreHover = true;
    if (ignoreHoverTimeout) {
        clearTimeout(ignoreHoverTimeout);
    }

    if (ms <= 0) {
        if (currentlyHoveredItem && ignoreHoverItem === currentlyHoveredItem) {
            // Ignore, and wait for next timer
            return;
        }
        endIgnoreHover();
        return;
    }
    ignoreHoverTimeout = setTimeout(() => {
        if (currentlyHoveredItem && ignoreHoverItem === currentlyHoveredItem) {
            // Ignore, and wait for next timer
            return;
        }
        endIgnoreHover();
    }, ms);
}

function endIgnoreHover() {
    ignoreHover = false;

    // Remove listener
    window.removeEventListener('mousemove', onMouseMove);

    ignoreHoverTriangle = null;

    const item = ignoreHoverItem;
    ignoreHoverItem = null;

    if (isPopped.value) {
        return;
    }

    // Execute mouseover again: if we are above a different context menu item: close the popup and/or open a new one
    if (currentlyHoveredItem && currentlyHoveredItem !== item) {
        onHoverItem(currentlyHoveredItem);
    }
}

function onHoverItem(item: ContextMenuItemApi) {
    if (isIOS && childMenu.value) {
        // The items behind a submenu can't be chosen
        return;
    }
    currentlyHoveredItem = item;

    if (shouldIgnoreHover()) {
        return;
    }

    // Update hover style
    const wasHovered = item.isHovered;
    item.isHovered = true;

    if (disableHoverChildMenus) {
        // Never automatically show a child menu
        return;
    }

    if (!wasHovered && hoverTimeout) {
        clearTimeout(hoverTimeout);
        hoverTimeout = null;
    }

    if (item.childContextMenu) {
        if (!wasHovered) {
            setChildMenu(null).catch(reportCaughtException('browser.components.context_menu_view'));
            hoverTimeout = setTimeout(() => {
                if (item.isHovered && currentlyHoveredItem === item && !shouldIgnoreHover() && item.childContextMenu && !item.childContextMenu.componentInstance()) {
                    // TODO: Wait x ms hover delay, and check is the cursor is still hovered

                    if (isPopped.value) {
                        return;
                    }
                    // Present child context menu + send close event to parent
                    const el = item.el as HTMLElement;

                    if (el.classList.contains('disabled')) {
                        return;
                    }
                    const bounds = el.getBoundingClientRect();

                    item.childContextMenu.properties.x = bounds.right;
                    item.childContextMenu.properties.y = bounds.top;
                    item.childContextMenu.properties.xPlacement = 'right';
                    item.childContextMenu.properties.yPlacement = 'bottom';
                    item.childContextMenu.properties.parentMenu = selfApi;
                    item.childContextMenu.properties.wrapWidth = el.clientWidth;

                    setChildMenu(item.childContextMenu as ComponentWithProperties).catch(reportCaughtException('browser.components.context_menu_view'));
                    item.present(item.childContextMenu.setDisplayStyle('overlay'));
                }
            }, 150);
        }
    } else {
        setChildMenu(null).catch(reportCaughtException('browser.components.context_menu_view'));
    }
}

function onMouseLeaveItem(item: ContextMenuItemApi) {
    if (currentlyHoveredItem === item) {
        currentlyHoveredItem = null;

        if (item === ignoreHoverItem) {
            delayHover(50);
        }
    }

    // Update hover style if changed
    item.isHovered = false;
}

/** On iOS the submenu lies over this menu, which stays visible behind it. */
function openSubmenuOverItem(item: ContextMenuItemApi) {
    const submenu = item.childContextMenu;
    if (!submenu || !item.el || !context.value || isPopped.value) {
        return;
    }
    // Not getBoundingClientRect: that includes the scale of a running animation
    const width = parseFloat(getComputedStyle(context.value).width);
    const rowTop = (top.value ?? 0) + item.el.offsetTop - (item.el.offsetParent?.scrollTop ?? 0);
    // The padding of a menu above and below its rows
    const padding = 10;
    submenu.properties.anchor = { left: left.value ?? 0, top: rowTop - padding, width, height: item.el.offsetHeight + padding * 2 };
    submenu.properties.preferredWidth = width;
    submenu.properties.parentMenu = selfApi;
    // The title stays where it is in the row, also when only other rows have an icon
    const indented = !!item.el.querySelector<HTMLElement>(':scope > .left')?.offsetWidth;
    submenu.properties.header = item.submenuHeader && { ...item.submenuHeader, indented };
    childMenu.value = submenu;
    item.present(submenu.setDisplayStyle('overlay'));
}

function onClickMenu() {
    if (isIOS) {
        // A tap on the menu behind the submenu goes back to it
        popChildMenu(true).catch(reportCaughtException('browser.components.context_menu_view'));
    }
}

function goBack() {
    props.parentMenu?.popChildMenu().catch(reportCaughtException('browser.components.context_menu_view'));
}

function onClickItem(item: ContextMenuItemApi, event: Event) {
    if (isIOS && childMenu.value) {
        onClickMenu();
        return;
    }
    if (item.clicked || (item.childContextMenu && item.el?.classList.contains('disabled'))) {
        return;
    }
    if (isIOS && item.childContextMenu) {
        openSubmenuOverItem(item);
        return;
    }
    item.clicked = true;

    if (item.childContextMenu) {
        // No click actions
        if (disableHoverChildMenus || (('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || ((navigator as any).msMaxTouchPoints > 0))) {
            // Show child menu and replace self

            if (!item.childContextMenu.componentInstance() && !shouldIgnoreHover()) {
                // Only on Android the submenu gets the same anchor, and keeps it marked
                isReplaced.value = isAndroid;
                pop(true).catch(reportCaughtException('browser.navigation.pop'));

                // Present child context menu + send close event to parent
                const el = item.el as HTMLElement;
                const bounds = el.getBoundingClientRect();

                // TODO: calculate better position
                item.childContextMenu.properties.x = bounds.left;
                item.childContextMenu.properties.y = bounds.top;
                item.childContextMenu.properties.xPlacement = 'right';
                item.childContextMenu.properties.yPlacement = 'bottom';
                item.childContextMenu.properties.parentMenu = null;
                if (isAndroid) {
                    // The submenu opens in the same place
                    Object.assign(item.childContextMenu.properties, { x: props.x, y: props.y, anchor: props.anchor, header: item.submenuHeader });
                }
                item.present(item.childContextMenu.setDisplayStyle('overlay'));
            }
        }
        return;
    }

    // We need to delay click events because otherwise for some unknown reason, it would trigger again on a 'popup' and close it immediately
    setTimeout(() => {
        item.emitClick(event);
    }, 10);

    // Wait to pop to let the browser handle events (e.g. label > checkbox)
    delayPop(true);
}

async function setChildMenu(component: ComponentWithProperties | null) {
    if (childMenu.value === component) {
        return;
    }

    await popChildMenu();
    childMenu.value = component;

    // Capture initial mouse X + Y Position,
    // calculate the triangle in which region we shouldn't hover
    // keep adjusting the triangle as the mouse moves, but if the mouse stops too long, stop

    if (component && currentlyHoveredItem && !ignoreHoverItem) {
        // If the cursor now moves to the newly created context menu, we'll add a delay and prevent any other context menu hovering
        ignoreHoverItem = currentlyHoveredItem;

        // We cant calculate the triangle yet, because the child menu is not yet mounted
        ignoreHoverTriangle = null;
        delayHover(50);
        window.addEventListener('mousemove', onMouseMove, { passive: true });
    }
}

function calculateHoverTriangle(mouseX: number, mouseY: number) {
    if (!childMenu.value) {
        return;
    }
    const instance = childMenu.value.componentInstance();
    if (!instance) {
        return;
    }

    // Get the child element, since the main element covers the whole window
    const element = instance.$el.childNodes[0] as HTMLElement;

    if (!element) {
        return;
    }

    const bounds = element.getBoundingClientRect();

    const contextX = bounds.left;
    const contextY = bounds.top;
    const contextY2 = bounds.bottom;
    const contextX2 = bounds.right;

    if (contextX < mouseX) {
        // Menu is on the left side

        return {
            p1: { x: mouseX + 5, y: mouseY },
            p2: { x: contextX2, y: contextY },
            p3: { x: contextX2, y: contextY2 },
        };
    } else {
        return {
            p1: { x: mouseX - 5, y: mouseY },
            p2: { x: contextX, y: contextY },
            p3: { x: contextX, y: contextY2 },
        };
    }
}

function updateHoverTriangle(mouseX: number, mouseY: number) {
    const triangle = calculateHoverTriangle(mouseX, mouseY);
    if (triangle) {
        ignoreHoverTriangle = triangle;
    }
}

function shouldIgnoreHover() {
    return isPopped.value || (
        childMenu.value && (
            ignoreHover
        )
    );
}

function onMouseMove(event: MouseEvent) {
    if (!childMenu.value) {
        // Wait for timer to end
        return;
    }

    const mouseX = event.clientX;
    const mouseY = event.clientY;

    const isStillHovered = currentlyHoveredItem && currentlyHoveredItem === ignoreHoverItem;

    if (ignoreHoverTriangle === null || isStillHovered) {
        // We don't have triangle yet, probably because we didn't yet have the position
        // of the mouse and the context menu

        // Just update the triangle for now, but don't expand the delay

        updateHoverTriangle(mouseX, mouseY);

        return;
    }

    // Check if mouse position is inside the triangle

    const p1 = ignoreHoverTriangle.p1;
    const p2 = ignoreHoverTriangle.p2;
    const p3 = ignoreHoverTriangle.p3;

    if (!triangleContains(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y, mouseX, mouseY)) {
        // Outside triangle:
        // stop delay if we aren't hovering any longer
        delayHover(0);
        return;
    }

    // Mouse is inside the triangle
    // Expand

    delayHover(50);

    // TODO: adjust triangle

    // if X position got closer, then we'll adjust the triangle again
    const triangle = calculateHoverTriangle(mouseX, mouseY);
    if (triangle && Math.abs(p1.x - p2.x) > Math.abs(triangle.p1.x - triangle.p2.x)) {
        ignoreHoverTriangle = triangle;
    }
}

function delayPop(popParents = false) {
    if (isPopped.value) {
        // Ignore
        return;
    }

    isPopped.value = true;

    // Allow some time to let the browser handle some events (e.g. label > update checkbox)
    setTimeout(() => {
        // set isPopped to false again, to force pop
        isPopped.value = false;
        pop(popParents).catch(reportCaughtException('browser.navigation.pop'));
    }, 80);
}

async function pop(popParents = false, goesBack = false) {
    if (isPopped.value || hide.value) {
        // Ignore
        return;
    }
    isGoingBack.value = goesBack;
    console.log('Popping ContextMenuView');
    isPopped.value = true;
    await popChildMenu();

    // Trigger hide animation
    hide.value = true;
    // setTimeout(() => {
    await parentPop({ force: true });
    // }, 200);

    if (popParents && props.parentMenu) {
        await props.parentMenu.pop(true);
    }
}

function onKey(event: KeyboardEvent) {
    if (event.defaultPrevented || event.repeat) {
        console.log('on key prevented');
        return;
    }

    const key = event.key || event.keyCode;

    if (key === 'Escape' || key === 'Esc' || key === 27) {
        console.log('Pop with ESC');
        pop(true).catch(reportCaughtException('browser.navigation.pop'));
        event.preventDefault();
    }
}

onActivated(() => {
    document.addEventListener('keydown', onKey);
});

onDeactivated(() => {
    document.removeEventListener('keydown', onKey);
});

// The public surface exposed to child menus (as parentMenu) and to consumers
// holding a ref to this component.
const selfApi: ParentMenuApi = {
    pop,
    popChildMenu: () => popChildMenu(true),
    get isPopped() {
        return isPopped.value;
    },
    get el() {
        return containerEl.value;
    },
};

defineExpose({
    pop,
    onHoverItem,
    onMouseLeaveItem,
    onClickItem,
    get childMenu() {
        return childMenu.value;
    },
    get isPopped() {
        return isPopped.value;
    },
    get el() {
        return containerEl.value;
    },
});
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use '@stamhoofd/ui/overlays/context-menu.scss' as menu;
@use '@stamhoofd/ui/overlays/platform-menu.scss';

.context-menu-container {
    position: fixed;
    z-index: 10000;
    left: 0;
    top: 0;
    bottom: 0;
    right: 0;

    // The view below does not scroll while the menu is open
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;

    &.disableDismiss {
        pointer-events: none;

        > * {
            pointer-events: all;
        }
    }

    &.hasParent {
        pointer-events: none;

        .context-menu {
            pointer-events: auto;
        }
    }

    // A scroll container has a touch-action of its own, also when there is nothing to scroll
    .context-menu-content:not(.scrollable) {
        touch-action: none;
    }

    .context-menu {
        transform-origin: 0% 0%;
        transition: transform 0.2s;

        &.top {
            transform-origin: 0% 100%;
        }

        &.left {
            transform-origin: 100% 0%;

            &.top {
                transform-origin: 100% 100%;
            }
        }

    }

    &.show-enter-active,
    &.show-leave-active {
        transition: opacity 0.2s;
    }

    &.show-enter-from /* .fade-leave-active below version 2.1.8 */ {
        // Instant appearing context menu! (only leave animation)
        opacity: 0;

        .context-menu {
            transform: scale(0.8, 0.8);
        }
    }

    &.show-leave-to /* .fade-leave-active below version 2.1.8 */ {
        // Instant appearing context menu! (only leave animation)
        opacity: 0;

        .context-menu {
            transform: scale(0.8, 0.8);
        }
    }

    .triangle {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        top: 0;
        background: red;
        opacity: 0.5;
        pointer-events: none;
        z-index: 100000;
    }
}

.context-menu {
    @include menu.panel;

    &.ios {
        @include platform-menu.ios;
        @include platform-menu.ios-open;
    }

    &.ios.submenu {
        @include platform-menu.ios-submenu-open;
    }

    &.android {
        @include platform-menu.android;
        @include platform-menu.android-open;
    }
}

.context-menu-container:has(> .ios, > .android) {
    // The menu has its own animation. An opacity on the container would also turn off the blur of the glass.
    &.show-enter-active,
    &.show-leave-active {
        transition: none;
        opacity: 1;
    }

    > .context-menu {
        transition: scale 0.3s;
        transform: none;
    }

    &.show-leave-active > .ios {
        @include platform-menu.ios-close;
    }

    &.show-leave-active > .android {
        @include platform-menu.android-close;
    }

    // Back to the menu below, or together with it
    &.back.show-leave-active > .submenu {
        @include platform-menu.ios-submenu-close;
    }

    &.show-leave-active:not(.back) > .submenu,
    &.replaced.show-leave-active > .context-menu {
        animation: menu-fade-out 0.15s linear forwards;
    }
}
</style>
