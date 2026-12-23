<template>
    <dialog
        ref="dialog"
        class="st-dialog"
        :aria-labelledby="titleId"
        @close="syncClose"
        @cancel="onCancel"
        @pointerdown.capture="onPointerDown"
        @click.self="onClickBackdrop"
    >
        <template v-if="open">
            <h1 :id="titleId" class="title">
                {{ title }}
            </h1>
            <div v-if="$slots.default" class="body">
                <slot />
            </div>
            <div class="actions">
                <slot name="actions" />
            </div>
        </template>
    </dialog>
</template>

<script setup lang="ts">
import { useWebEnvironment } from '@stamhoofd/web-environment/WebEnvironment';
import { nextTick, onActivated, onBeforeUnmount, onDeactivated, useId, useTemplateRef, watchPostEffect } from 'vue';

const props = withDefaults(defineProps<{
    /** The question or statement, e.g. ‘Passkey van Sofie verwijderen?’. */
    title: string;
    /** Ignores Escape and clicks outside the dialog, e.g. while an action is loading. */
    disableDismiss?: boolean;
}>(), {
    disableDismiss: false,
});

defineSlots<{
    /** What happens when the user confirms, e.g. in an STSecondaryText. */
    default?(): any;
    /**
     * The buttons, with the main action first. It is shown on the right on wide screens.
     * The first enabled button gets the focus when the dialog opens. The content is mounted when the dialog opens.
     * Set the `availableAt` of an STButton at the moment you open the dialog.
     */
    actions(): any;
}>();

const open = defineModel<boolean>('open', { required: true });
const dialog = useTemplateRef('dialog');
const titleId = useId();
const environment = useWebEnvironment();

watchPostEffect(() => {
    const element = dialog.value;
    if (!element || !open.value) {
        element?.close();
        return;
    }
    // A kept-alive view that is not shown has its dialog outside the page, where it cannot open
    if (!element.open && element.isConnected) {
        element.showModal();
    }
});

// A dialog that leaves the page with a kept-alive view is no longer modal when it comes back
let leftPage = false;

onDeactivated(() => {
    leftPage = true;
});

onActivated(() => {
    const element = dialog.value;
    if (!leftPage || !element) {
        return;
    }
    leftPage = false;
    if (open.value) {
        element.close();
        element.showModal();
    }
});

// Close while connected so the browser restores focus even with v-if.
onBeforeUnmount(() => dialog.value?.close());

function dismiss() {
    if (!props.disableDismiss) {
        open.value = false;
    }
}

// Browsers let a page cancel Escape only a few times in a row. After that they close the dialog anyway.
let closedAgainstDismiss = false;

function onCancel(event: Event) {
    closedAgainstDismiss = props.disableDismiss && !event.cancelable;
    event.preventDefault();
    dismiss();
}

async function syncClose() {
    if (closedAgainstDismiss) {
        closedAgainstDismiss = false;
        // Unless the view closed the dialog in the meantime
        if (open.value && dialog.value && !dialog.value.open) {
            dialog.value.showModal();
        }
        return;
    }
    // A native dialog form can close the dialog without going through v-model.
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

function onClickBackdrop(event: MouseEvent) {
    // On touch devices a tap beside the dialog is too easy to do by accident
    if (!environment.isTouch && startedOutside && outside(event)) {
        dismiss();
    }
}
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles';

// The look of CenteredMessageView in @stamhoofd/components
.st-dialog {
    box-sizing: border-box;
    width: 350px;
    max-width: calc(100vw - 30px);
    max-height: calc(100 * var(--vh, 1dvh) - 30px);
    padding: 20px;
    overflow: hidden auto;
    border: 0;
    border-radius: $border-radius-modals;
    background: $color-background;
    color: $color-dark;
    @extend %style-overlay-shadow;

    &::backdrop {
        background: rgba(0, 0, 0, 0.3);

        @media (prefers-color-scheme: dark) {
            background: rgba(8, 8, 8, 0.7);
        }
    }

    > .title {
        margin: 10px 0 0;
        padding-bottom: 10px;
        text-align: left;
        @extend %style-title-2;
    }

    > .actions {
        display: flex;
        flex-direction: column;
        gap: 7px;
        padding-top: 20px;
    }

    @media (min-width: 550px) {
        width: 550px;
        padding: 30px 40px;

        > .actions {
            flex-flow: row-reverse wrap;
            justify-content: flex-start;
            margin: 25px -40px -30px;
            padding: 15px 40px;
            border-top: $border-width-thin solid $color-border-shade;
        }
    }
}
</style>
