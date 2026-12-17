<template>
    <Teleport to="body" :disabled="native">
        <div
            ref="menu"
            class="st-context-menu"
            :popover="native ? 'auto' : undefined"
            hidden
            @keydown.esc.prevent="closeAndRestoreFocus"
            role="group"
            :aria-label="label"
            @beforetoggle="onToggle"
            @mousedown.self.prevent
            @keydown.down.prevent="move(1)"
            @keydown.up.prevent="move(-1)"
            @focusout="onFocusOut"
        >
            <template v-for="action in actions" :key="action.id">
                <hr v-if="action.separator" @mousedown.prevent>
                <button type="button" class="context-menu-item" :class="{ destructive: action.destructive }" @click="select(action.id)">
                    <STIcon :name="action.icon" size="medium" />
                    <span>{{ action.label }}</span>
                </button>
            </template>
        </div>
    </Teleport>
</template>

<script setup lang="ts">
import STIcon from '#typography/STIcon.vue';
import { nextTick, onBeforeUnmount, useTemplateRef, watch } from 'vue';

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
    document.removeEventListener('pointerdown', outside, true);
}

onBeforeUnmount(cleanup);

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

function onFocusOut(event: FocusEvent) {
    if (event.relatedTarget instanceof Node && !menu.value?.contains(event.relatedTarget)) {
        close();
    }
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
function open(event: MouseEvent) {
    const trigger = event.currentTarget as HTMLElement;
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('button, input, label, a[href], [tabindex]') : null;
    const control = target instanceof HTMLLabelElement ? target.control : target;
    const fallback = trigger.tabIndex >= 0 ? trigger : trigger.querySelector<HTMLButtonElement>('button:enabled') ?? trigger;
    const opener = control && trigger.contains(control) ? control : fallback;
    const rect = trigger.getBoundingClientRect();
    const pointer = event.type === 'contextmenu' && (event.clientX !== 0 || event.clientY !== 0);
    const x = pointer ? event.clientX : rect.right;
    const y = pointer ? event.clientY : rect.bottom;
    // A row can supply its own actions in the same click handler.
    opening = true;
    void nextTick(() => {
        opening = false;
        show(x, y, pointer ? y : rect.top, pointer, opener);
    });
}

function show(x: number, y: number, above: number, pointer: boolean, opener: HTMLElement) {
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
    panel.hidden = false;
    if (native) {
        panel.showPopover();
    } else {
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('keydown', onBodyKeydown);
    }
    panel.style.removeProperty('--menu-top');
    const { width, height } = panel.getBoundingClientRect();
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
@use '@stamhoofd/scss/base/text-styles' as *;

.st-context-menu {
    @extend %style-overlay-shadow;
    position: fixed;
    z-index: 10000;
    inset: var(--menu-top, 8px) auto auto;
    margin: 0;
    box-sizing: border-box;
    background: $color-background;
    border: $border-width-thin solid $color-border;
    padding: 8px 7px;
    border-radius: $border-radius-modals;
    width: 230px;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - var(--menu-top, 8px) - 8px);
    max-height: calc(100dvh - var(--menu-top, 8px) - 8px);
    overflow: auto;

    hr {
        margin: 6px -7px;
        border: none;
        border-top: $border-width-thin solid $color-border;
    }

    .context-menu-item {
        @extend %style-context-menu-item;
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        box-sizing: border-box;
        padding: 3px 8px;
        min-height: 26px;
        cursor: pointer;
        color: $color-dark;
        border-radius: $border-radius;
        text-align: left;
        overflow-wrap: anywhere;

        &.destructive { color: $color-error; }
        &:hover, &:focus-visible { background: $color-background-shade-darker; }

        &:focus-visible {
            outline: 2px solid currentColor;
            outline-offset: -2px;
        }

        @media (max-width: 450px) {
            min-height: 44px;
        }
    }
}
</style>
