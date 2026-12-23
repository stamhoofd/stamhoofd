<template>
    <div ref="dialog" class="st-dialog" :role="role" :aria-labelledby="titleId" tabindex="-1">
        <h1 :id="titleId" class="title">
            {{ title }}
        </h1>
        <div v-if="$slots.default" class="body">
            <slot />
        </div>
        <div ref="actions" class="actions">
            <slot name="actions" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { onMounted, useId, useTemplateRef } from 'vue';

withDefaults(defineProps<{
    /** The question or statement, e.g. ‘Passkey van Sofie verwijderen?’. */
    title: string;
    /** `alertdialog` for a dialog that interrupts the user and needs an answer, such as a confirmation. */
    role?: 'dialog' | 'alertdialog';
}>(), {
    role: 'dialog',
});

defineSlots<{
    /** What happens when the user confirms, e.g. in an STSecondaryText. */
    default?(): any;
    /**
     * The buttons, with the main action first. It is shown on the right on wide screens.
     * The first enabled button gets the focus when the dialog is shown, or the dialog itself while none is enabled.
     * Set the `availableAt` of an STButton at the moment you show the dialog.
     */
    actions(): any;
}>();

const dialog = useTemplateRef('dialog');
const actions = useTemplateRef('actions');
const titleId = useId();

onMounted(() => {
    // Without scrolling: whoever shows the dialog can still be moving it into place
    const target = actions.value?.querySelector<HTMLElement>('button:not(:disabled), a[href]') ?? dialog.value;
    target?.focus({ preventScroll: true });
});
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles';

// The look of CenteredMessageView in @stamhoofd/components
.st-dialog {
    box-sizing: border-box;
    width: 350px;
    max-width: 100%;
    max-height: 100%;
    padding: 20px;
    overflow: hidden auto;
    border-radius: $border-radius-modals;
    background: $color-background;
    color: $color-dark;
    @extend %style-overlay-shadow;

    // Only focused from code, while no button is enabled
    &:focus {
        outline: none;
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
