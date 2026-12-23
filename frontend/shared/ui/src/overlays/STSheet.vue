<template>
    <dialog v-if="variant !== 'bottom-sheet'" ref="dialog" class="st-sheet" :class="{ phone, menu: variant === 'menu', 'fit-content': height === 'content' }" :aria-label="title" @close="syncClose" @cancel.prevent="open = false" @pointerdown.capture="onPointerDown" @click.self="dismiss">
        <template v-if="variant === 'menu'">
            <slot />
            <MenuClose />
        </template>
        <div v-else class="content">
            <div class="sheet-close">
                <STButton v-if="phone" variant="text" @click="open = false">
                    {{ closeLabel }}
                </STButton>
                <STButton v-else variant="icon" icon="close" :label="closeLabel" @click="open = false" />
            </div>
            <div class="heading">
                <STTitle>{{ title }}</STTitle>
            </div>
            <slot />
        </div>
    </dialog>
</template>

<script setup lang="ts">
import { ComponentWithProperties, useDismiss, usePresent } from '@stamhoofd/browser-navigation';
import { useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, onUnmounted, useCssModule, useTemplateRef, watch, watchPostEffect } from 'vue';
import STButton from '#actions/STButton.vue';
import STTitle from '#typography/STTitle.vue';

const props = defineProps<{
    title: string;
    /** A menu supplies its own header. Full-screen phone menus keep the close button visible. */
    variant?: 'default' | 'menu' | 'bottom-sheet';
    closeLabel: string;
    /** Align the sheet below the trailing edge of this element on desktop. */
    anchor?: HTMLElement | null;
    /** start aligns the sheet with the left edge of the anchor instead, such as for a dropdown. */
    align?: 'start' | 'end';
    /** content makes a short menu on a phone as high as its content, instead of almost the full screen. */
    height?: 'full' | 'content';
}>();
const slots = defineSlots<{
    default(): any;
}>();

const phone = useIsPhone();
const fullScreenMenu = computed(() => phone && props.variant === 'menu' && props.height !== 'content');
const open = defineModel<boolean>('open', { required: true });
const dialog = useTemplateRef('dialog');

let dismissSheet: ReturnType<typeof useDismiss> | undefined;
const styles = useCssModule();
const MenuClose = () => h(STButton, {
    class: [styles.menuClose, !fullScreenMenu.value && styles.keyboardOnly],
    variant: 'icon',
    icon: 'close',
    label: props.closeLabel,
    onClick: () => {
        if (dismissSheet) {
            return dismissSheet();
        }
        open.value = false;
    },
});

const present = usePresent();
onMounted(() => {
    watch(() => open.value && props.variant === 'bottom-sheet', async (shown, _, onCleanup) => {
        if (!shown) {
            return;
        }
        // Navigation owns the sheet, including swipe, backdrop, Escape and browser back.
        const Menu = defineComponent({
            setup() {
                dismissSheet = useDismiss();
                onUnmounted(() => {
                    dismissSheet = undefined;
                    open.value = false;
                });
                return () => h('div', { class: styles.bottomMenu }, [slots.default(), h(MenuClose)]);
            },
        });
        onCleanup(() => {
            void dismissSheet?.();
        });
        await present({
            components: [new ComponentWithProperties(Menu)],
            modalDisplayStyle: 'bottom-sheet',
            bottomSheetLabel: props.title,
        });
    }, { immediate: true });
});

watchPostEffect((cleanup) => {
    const sheet = dialog.value;
    if (!sheet || !open.value) {
        sheet?.close();
        return;
    }
    // Let showModal focus the dialog before it can open the first picker on iOS.
    sheet.autofocus = fullScreenMenu.value;
    if (!sheet.open) {
        sheet.showModal();
    }
    if (phone) {
        return;
    }
    const anchor = props.anchor;
    if (!anchor) {
        sheet.style.removeProperty('--anchor-top');
        sheet.style.removeProperty('--anchor-right');
        return;
    }

    // Layout shifts can move the trigger without resizing it or scrolling.
    let frame: number;
    let top: number;
    let right: number;
    const position = () => {
        const rect = anchor.getBoundingClientRect();
        const inset = props.align === 'start'
            ? document.documentElement.clientWidth - rect.left - sheet.offsetWidth
            : document.documentElement.clientWidth - rect.right;
        if (top !== rect.bottom || right !== inset) {
            top = rect.bottom;
            right = inset;
            sheet.style.setProperty('--anchor-top', top + 6 + 'px');
            sheet.style.setProperty('--anchor-right', right + 'px');
        }
        frame = requestAnimationFrame(position);
    };
    position();
    cleanup(() => cancelAnimationFrame(frame));
});

// Close while connected so the browser restores focus even with v-if.
onBeforeUnmount(() => dialog.value?.close());

async function syncClose() {
    // A native dialog form can close the sheet without going through v-model.
    if (open.value && dialog.value && !dialog.value.open) {
        open.value = false;
        await nextTick();
        if (open.value && dialog.value && !dialog.value.open) {
            dialog.value.showModal();
        }
    }
}

let startedOutside = false;

function onPointerDown(event: PointerEvent) {
    startedOutside = outside(event);
}

function outside(event: MouseEvent) {
    const rect = dialog.value!.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
}

function dismiss(event: MouseEvent) {
    if (startedOutside && outside(event)) {
        open.value = false;
    }
}
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-sheet {
    --st-horizontal-padding: 20px;
    --sheet-viewport-height: calc(100 * var(--vh, min(1dvh, 1lvh)));
    --sheet-width: 400px;
    --sheet-top: max(12px, var(--anchor-top, 16px));
    position: fixed;
    inset: var(--sheet-top) clamp(12px, var(--anchor-right, 16px), 100% - var(--sheet-width) - 12px) auto auto;
    margin: 0;
    box-sizing: border-box;
    padding: 0;
    width: min(var(--sheet-width), 100% - 24px);
    max-width: none;
    max-height: calc(var(--sheet-viewport-height) - 24px);
    // Shift only the part that would overflow, using the dialog's own height.
    transform: translateY(min(0px, var(--sheet-viewport-height) - var(--sheet-top) - 12px - 100%));
    overscroll-behavior: contain;
    background: $color-background;
    @include raised-surface;
    color: $color-dark;
    @include menu-border;
    border-radius: 16px;
    box-shadow: 0 16px 25px rgba(0, 0, 0, 0.15);

    &.menu {
        --sheet-width: 320px;
        border-radius: $border-radius;

        &[open] {
            display: flex;
            flex-direction: column;
        }
    }

    &::backdrop {
        background: transparent;
    }

    .heading {
        font-size: 24px;
        font-weight: $font-weight-semibold;
        line-height: 1.4;
        margin: 6px 0 18px;
    }

    .content {
        padding: 6px 20px max(20px, env(safe-area-inset-bottom));
    }

    .sheet-close {
        display: flex;
        justify-content: flex-end;
    }

    &.phone {
        --safe-left: env(safe-area-inset-left);
        --safe-right: env(safe-area-inset-right);
        --safe-bottom: env(safe-area-inset-bottom);
        --sheet-top: calc(44px + env(safe-area-inset-top));
        inset: var(--sheet-top) 0 auto;
        transform: none;
        width: 100%;
        height: calc(var(--sheet-viewport-height) - var(--sheet-top));
        max-height: none;
        border-radius: 16px 16px 0 0;

        &.fit-content {
            inset: auto 0 0;
            height: auto;
            max-height: calc(var(--sheet-viewport-height) - var(--sheet-top));
        }

        &.menu {
            padding-inline: var(--safe-left) var(--safe-right);
        }

        // A short menu has no scrolling content that runs on to the edges
        &.menu.fit-content {
            padding: 6px calc(5px + var(--safe-right)) calc(16px + var(--safe-bottom)) calc(5px + var(--safe-left));
        }

        .content {
            padding-left: max(20px, var(--safe-left));
            padding-right: max(20px, var(--safe-right));
        }

        &::backdrop {
            background: rgba(0, 0, 0, 0.25);

            @include when-dark {
                background: rgba(0, 0, 0, 0.5);
            }
        }
    }
}
</style>

<style module lang="scss">
.bottomMenu {
    display: flex;
    flex-direction: column;
    max-height: var(--st-bottom-sheet-content-max-height);
    padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
}

.menuClose {
    flex: none;
    align-self: flex-end;
    margin: 0 8px calc(8px + var(--safe-bottom, var(--st-safe-area-bottom, 0px)));

    &.keyboardOnly:not(:focus-visible) {
        position: absolute;
        clip-path: inset(50%);
    }
}
</style>
