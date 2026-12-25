<template>
    <Teleport to="body" :disabled="native">
        <div
            ref="menu"
            class="st-context-menu"
            :class="platform"
            :popover="native ? 'auto' : undefined"
            hidden
            @keydown.esc.prevent="closeAndRestoreFocus"
            role="group"
            :aria-label="label"
            @beforetoggle="onToggle"
            @mousedown.self.prevent
            @keydown.down.prevent="move(1)"
            @keydown.up.prevent="move(-1)"
        >
            <div class="context-menu-content">
                <template v-for="(group, index) in groups" :key="group[0].id">
                    <hr v-if="index > 0" class="context-menu-line" @mousedown.prevent>
                    <div class="context-menu-group" role="group">
                        <button v-for="action in group" :key="action.id" type="button" class="context-menu-item" :class="{ destructive: action.destructive }" @click="select(action.id)">
                            <span class="left"><STIcon :name="action.icon" size="small" /></span>
                            <span class="middle">{{ action.label }}</span>
                        </button>
                    </div>
                </template>
            </div>
        </div>
    </Teleport>
</template>

<script setup lang="ts">
import STIcon from '#typography/STIcon.vue';
import { useIsAndroid, useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import { computed, nextTick, onBeforeUnmount, useTemplateRef, watch } from 'vue';
import type { MenuAnchor } from './placeMenu.ts';
import { placeMenu } from './placeMenu.ts';

const props = defineProps<{
    /** Accessible name of the action group. */
    label: string;
    /** Translated actions with unique IDs. A separator starts a new group. */
    actions: readonly { id: string; label: string; icon: string; destructive?: boolean; separator?: boolean }[];
}>();

const emit = defineEmits<{
    select: [id: string];
    close: [];
}>();

const isIOS = useIsIOS();
const isAndroid = useIsAndroid();
const platform = isIOS ? 'ios' : (isAndroid ? 'android' : undefined);

const groups = computed(() => {
    const groups: (typeof props.actions[number])[][] = [];
    for (const action of props.actions) {
        if (action.separator || groups.length === 0) {
            groups.push([]);
        }
        groups[groups.length - 1].push(action);
    }
    return groups;
});

// Contained views clip fixed descendants. Native popovers already use the top layer.
const native = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';
const menu = useTemplateRef<HTMLDivElement>('menu');

let previousFocus: HTMLElement | null = null;
let opening = false;

function closeAndRestoreFocus() {
    const target = previousFocus;
    close();
    if (target?.isConnected) {
        target.focus({ preventScroll: true });
    }
}

watch(() => props.actions.map(action => action.id), (ids, previous) => {
    if (opening && ids.length > 0) {
        return;
    }
    if (menu.value && !menu.value.hidden && (ids.length !== previous.length || ids.some((id, index) => id !== previous[index]))) {
        closeAndRestoreFocus();
    }
});

function outside(event: Event) {
    if (event.target instanceof Node && !menu.value?.contains(event.target)) {
        if (event.type === 'scroll' && menu.value?.contains(document.activeElement)) {
            closeAndRestoreFocus();
        } else {
            close();
        }
    }
}

function onBodyKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && event.target === document.body && !event.defaultPrevented) {
        event.preventDefault();
        closeAndRestoreFocus();
    }
}

function cleanup() {
    document.removeEventListener('keydown', onBodyKeydown);
    window.removeEventListener('blur', close);
    window.removeEventListener('resize', closeAndRestoreFocus);
    document.removeEventListener('scroll', outside, true);
    document.removeEventListener('focusin', outside, true);
    document.removeEventListener('pointerdown', outside, true);
}

onBeforeUnmount(dismiss);

function onToggle(event: Event) {
    if ((event as ToggleEvent).newState === 'closed') {
        dismiss();
    }
}

function dismiss() {
    const panel = menu.value;
    if (panel && !panel.hidden) {
        previousFocus = null;
        panel.hidden = true;
        cleanup();
        emit('close');
    }
}

function close() {
    if (native) {
        menu.value?.hidePopover();
    }
    dismiss();
}

function move(step: number) {
    const buttons = Array.from(menu.value!.querySelectorAll('button'));
    const index = buttons.findIndex(button => button === document.activeElement);
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
}

function select(id: string) {
    const focused = document.activeElement;
    emit('select', id);
    if (focused === document.activeElement) {
        closeAndRestoreFocus();
    } else {
        close();
    }
}

/** Set the active row and its actions before calling open during the click or contextmenu event. */
function open(event: MouseEvent, placement: 'pointer' | 'anchor' = event.type === 'contextmenu' ? 'pointer' : 'anchor') {
    const trigger = event.currentTarget as HTMLElement;
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('button, input, label, a[href], [tabindex]') : null;
    const control = target instanceof HTMLLabelElement ? target.control : target;
    const fallback = trigger.tabIndex >= 0 ? trigger : trigger.querySelector<HTMLButtonElement>('button:enabled') ?? trigger;
    const opener = control && trigger.contains(control) ? control : fallback;
    const rect = trigger.getBoundingClientRect();
    const pointer = placement === 'pointer' && (event.clientX !== 0 || event.clientY !== 0);
    const x = pointer ? event.clientX : rect.right;
    const y = pointer ? event.clientY : rect.bottom;
    // A row can supply its own actions in the same click handler.
    opening = true;
    void nextTick(() => {
        opening = false;
        show(x, y, pointer ? y : rect.top, pointer, opener, pointer ? { left: x, top: y, width: 0, height: 0 } : rect);
    });
}

function show(x: number, y: number, above: number, pointer: boolean, opener: HTMLElement, anchor: MenuAnchor) {
    const panel = menu.value;
    const first = panel?.querySelector('button');
    if (!panel || !first) {
        return;
    }
    if (opener.tabIndex >= 0) {
        previousFocus = opener;
    } else if (panel.hidden) {
        previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    window.addEventListener('blur', close);
    window.addEventListener('resize', closeAndRestoreFocus);
    document.addEventListener('scroll', outside, true);
    document.addEventListener('focusin', outside, true);
    panel.hidden = false;
    if (native) {
        panel.showPopover();
    } else {
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('keydown', onBodyKeydown);
    }
    panel.style.removeProperty('--menu-top');
    // Without the scale of the animation
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    if (platform) {
        const placement = placeMenu({
            coversAnchor: isIOS,
            anchor,
            menu: { width, height },
            viewport: { width: window.innerWidth, height: window.innerHeight },
            margin: { horizontal: 8, top: 8, bottom: 8 },
        });
        panel.style.left = placement.left + 'px';
        panel.style.setProperty('--menu-top', placement.top + 'px');
        for (const [name, value] of Object.entries(placement.variables)) {
            panel.style.setProperty(name, value);
        }
        first.focus({ preventScroll: true });
        return;
    }
    const left = pointer ? x : x - width;
    const top = y + height + 12 <= window.innerHeight ? y + 4 : above - height - 4;
    panel.style.left = Math.max(8, Math.min(left, window.innerWidth - width - 8)) + 'px';
    panel.style.setProperty('--menu-top', Math.max(8, top) + 'px');
    panel.scrollTop = 0;
    first.focus({ preventScroll: true });
}

defineExpose({ open });
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;
@use './context-menu.scss' as menu;
@use './platform-menu.scss';

.st-context-menu {
    @include menu.panel;

    inset: var(--menu-top, 8px) auto auto;
    margin: 0;
    width: 230px;
    min-width: min(230px, calc(100vw - 16px));
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - var(--menu-top, 8px) - 8px);
    max-height: calc(100dvh - var(--menu-top, 8px) - 8px);

    .context-menu-item {
        > .middle {
            white-space: normal;
            overflow-wrap: anywhere;
        }

        &:focus-visible {
            outline: 2px solid currentColor;
            outline-offset: -2px;
        }
    }

    &:not(.ios, .android) .context-menu-item:hover {
        background: $color-primary;
        color: $color-primary-contrast;
    }

    // For a mouse or trackpad on a tablet
    @media (hover: hover) {
        &:is(.ios, .android) .context-menu-item:hover {
            background: color-mix(in srgb, #{$color-dark} 9%, transparent);
        }
    }

    &.ios {
        @include platform-menu.ios;
        @include platform-menu.ios-open;
    }

    &.android {
        @include platform-menu.android;
        @include platform-menu.android-open;
    }
}
</style>
