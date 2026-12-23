<template>
    <div class="dialog-container" @mousedown.self="onClickOutside">
        <STDialog ref="dialog" class="dialog" :title="title" :role="role" aria-modal="true">
            <slot />
            <template #actions>
                <slot name="actions" />
            </template>
        </STDialog>
    </div>
</template>

<script setup lang="ts">
import { reportCaughtException } from '#errors/reportCaughtException';
import { useCurrentComponent, useFocused, usePop } from '@stamhoofd/browser-navigation';
import STDialog from '@stamhoofd/ui/overlays/STDialog.vue';
import { useWebEnvironment } from '@stamhoofd/web-environment/WebEnvironment';
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue';

/**
 * An STDialog in the modal stack, shown like a CenteredMessage: toasts, tooltips and menus stay above it.
 * Use it as the root of the view of your dialog, and present that view as an overlay:
 *
 * ```ts
 * await present({
 *     components: [new ComponentWithProperties(RemovePasskeyDialog, { passkey })],
 *     modalDisplayStyle: 'overlay',
 * });
 * ```
 *
 * The buttons close the dialog with `usePop()`.
 */

const props = withDefaults(defineProps<{
    /** The question or statement, e.g. ‘Passkey van Sofie verwijderen?’. */
    title: string;
    /** `alertdialog` for a dialog that interrupts the user and needs an answer, such as a confirmation. */
    role?: 'dialog' | 'alertdialog';
    /** Ignores Escape and clicks outside the dialog, e.g. while an action is loading. */
    disableDismiss?: boolean;
}>(), {
    role: 'dialog',
    disableDismiss: false,
});

defineSlots<{
    /** What happens when the user confirms, e.g. in an STSecondaryText. */
    default?(): any;
    /** The buttons, with the main action first. The first enabled button gets the focus. */
    actions(): any;
}>();

const pop = usePop();
const component = useCurrentComponent();
const focused = useFocused();
const environment = useWebEnvironment();
const dialog = useTemplateRef('dialog');

if (component) {
    // The dialog takes the focus of the modal stack, so the views below it ignore Escape and their shortcuts
    component.forceCanHaveFocus.value = true;
}

// Read before the dialog moves the focus to its first button
const focusedBefore = document.activeElement;
let closing = false;

function dismiss() {
    // The dialog stays on screen while it animates away
    if (props.disableDismiss || closing) {
        return;
    }
    closing = true;
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

function onClickOutside() {
    // On touch devices a tap beside the dialog is too easy to do by accident
    if (!environment.isTouch) {
        dismiss();
    }
}

/** The page below the dialog still takes the focus, so Tab moves between the controls of the dialog only. */
function keepFocusInside(event: KeyboardEvent) {
    const element = dialog.value?.$el as HTMLElement | undefined;
    const controls = Array.from(element?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled)') ?? []);
    if (controls.length === 0) {
        event.preventDefault();
        return;
    }
    const first = controls[0];
    const last = controls[controls.length - 1];
    const inside = element!.contains(document.activeElement);

    if (event.shiftKey && (!inside || document.activeElement === first)) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
        event.preventDefault();
        first.focus();
    }
}

function onKey(event: KeyboardEvent) {
    // Not focused: another dialog or popup was opened above this one
    if (event.defaultPrevented || !focused.value) {
        return;
    }
    if (event.key === 'Tab') {
        keepFocusInside(event);
    } else if (event.key === 'Escape' && !event.repeat) {
        event.preventDefault();
        dismiss();
    }
}

onMounted(() => {
    document.addEventListener('keydown', onKey);
});

onBeforeUnmount(() => {
    document.removeEventListener('keydown', onKey);
    if (focusedBefore instanceof HTMLElement && focusedBefore.isConnected) {
        focusedBefore.focus({ preventScroll: true });
    }
});
</script>

<style lang="scss">
// The backdrop and animation of CenteredMessageView. The modal stack shows and hides its components with these classes.
.dialog-container {
    position: fixed;
    z-index: 10000;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    padding: calc(15px + var(--st-safe-area-top, 0px)) calc(15px + var(--st-safe-area-right, 0px)) calc(15px + var(--st-safe-area-bottom, 0px)) calc(15px + var(--st-safe-area-left, 0px));
    background: rgba(0, 0, 0, 0.3);

    @media (prefers-color-scheme: dark) {
        background: rgba(8, 8, 8, 0.7);
    }

    &.show-enter-active {
        transition: opacity 0.3s;

        > .dialog {
            transition: transform 0.3s cubic-bezier(0, 0, 0.2, 1);
        }
    }

    &.show-leave-active {
        transition: opacity 0.25s;

        > .dialog {
            transition: transform 0.25s cubic-bezier(0.4, 0, 1, 1);
        }
    }

    &.show-enter-from,
    &.show-leave-to {
        opacity: 0;

        // With reduced motion, the dialog does not slide
        @media (not (prefers-reduced-motion)) {
            > .dialog {
                transform: translateY(50vh);
            }
        }
    }
}
</style>
