<template>
    <form class="centered-message-container" :class="{ ios: isIOS, android: isAndroid }" @submit.prevent @mousedown="onClickOutside" @touchdown="onClickOutside">
        <div ref="dialog" class="centered-message" data-testid="centered-message" :class="{'single-button': centeredMessage.buttons.length === 1, 'few-buttons': !isIOS && !isAndroid && centeredMessage.buttons.length <= 2, 'multiple-buttons': centeredMessage.buttons.length > 2}" @mousedown.stop="" @touchdown.stop="">
            <div class="header">
                <Spinner v-if="centeredMessage.type === 'loading'" />
                <img v-else-if="centeredMessage.type === 'clock'" src="@stamhoofd/assets/images/illustrations/clock.svg" alt="">
                <img v-else-if="centeredMessage.type === 'health'" src="@stamhoofd/assets/images/illustrations/health-data.svg" alt="">
                <img v-else-if="centeredMessage.type === 'sync'" src="@stamhoofd/assets/images/illustrations/sync.svg" alt="">
                <span v-else-if="centeredMessage.type !== 'none'" :class="'icon '+centeredMessage.type" />
                <STIcon v-else-if="centeredMessage.icon && (isIOS || isAndroid)" :name="centeredMessage.icon" />
            </div>

            <h1>
                {{ centeredMessage.title }}
            </h1>
            <!-- On iOS and Android, only this part scrolls when the dialog does not fit, except on low screens -->
            <div ref="content" class="message-content">
                <!-- Whitespace is visible here (pre-wrap), so without a description the paragraph has to stay empty -->
                <p>{{ centeredMessage.docs ? centeredMessage.description + ' ' : centeredMessage.description }}<a v-if="centeredMessage.docs" ref="docsLink" class="inline-link" :href="centeredMessage.docs" target="_blank">{{ $t('%19t') }}</a></p>

                <div v-if="centeredMessage.diff" class="diff-container">
                    <STDiff v-for="item of centeredMessage.diff.items" :key="item.label" v-bind="item" :before-label="centeredMessage.diff.beforeLabel" :after-label="centeredMessage.diff.afterLabel" />
                </div>

                <div v-if="input" class="input-container" data-disable-enter-focus>
                    <STTextarea v-if="input.multiline" ref="inputElement" v-model="input.value" size="small" :label="input.label" :placeholder="input.placeholder" :invalid="!!errors.errorBox" />
                    <STInput v-else ref="inputElement" v-model="input.value" :label="input.label" :placeholder="input.placeholder" :invalid="!!errors.errorBox" autocomplete="off" />
                </div>

                <STErrorsDefault :error-box="errors.errorBox" />

                <div v-if="centeredMessage.checkbox" class="checkbox-container">
                    <Checkbox v-model="isChecked">
                        {{ centeredMessage.checkbox.text }}
                    </Checkbox>
                </div>
            </div>

            <div class="buttons" :class="{'single-button': centeredMessage.buttons.length === 1, 'multiple-buttons': centeredMessage.buttons.length > 2}">
                <LoadingButton v-for="(button, index) in centeredMessage.buttons" :key="index" :loading="button.loading">
                    <ProgressOutline :progress="getProgress(button)" :radius="outlineRadius" class="button-progress-outline" :class="button.type">
                        <a v-if="button.href" ref="buttons" :href="isDisabled(button) ? undefined : button.href" class="button full" :class="[button.type, { disabled: isDisabled(button), wrap: isIOS || isAndroid }]" data-testid="centered-message-button" @click="onClickButton(button)">
                            <span v-if="button.icon" class="icon" :class="button.icon" />
                            <span>{{ button.text }}</span>
                        </a>
                        <button v-else ref="buttons" class="button full wrap" :class="button.type" type="button" :tabindex="0" data-testid="centered-message-button" :disabled="isDisabled(button)" @click="onClickButton(button)">
                            <span v-if="button.icon" class="icon" :class="button.icon" />
                            <span>{{ button.text }}</span>
                        </button>
                    </ProgressOutline>
                </LoadingButton>
            </div>
        </div>
    </form>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '#errors/reportCaughtException';
import { usePop } from '@stamhoofd/browser-navigation';
import { useIsAndroid, useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';

import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STTextarea from '@stamhoofd/ui/inputs/STTextarea.vue';
import STDiff from '@stamhoofd/ui/typography/STDiff.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { useResizeObserver } from '@stamhoofd/ui/hooks/useResizeObserver.ts';
import { ViewportHelper } from '../ViewportHelper';
import { ErrorBox } from '../errors/ErrorBox';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import LoadingButton from '../navigation/LoadingButton.vue';
import ProgressOutline from '../ProgressOutline.vue';
import Spinner from '../Spinner.vue';
import type { CenteredMessage, CenteredMessageButton } from './CenteredMessage';
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, useTemplateRef, watch } from 'vue';
import { useErrors } from '../errors/useErrors';

const props = defineProps<{
    centeredMessage: CenteredMessage;
}>();
const isClosing = ref(false);
const errors = useErrors();
const pop = usePop();
const isIOS = useIsIOS();
const isAndroid = useIsAndroid();
// The corner radius of the buttons and the 4px around them
const outlineRadius = isIOS ? 28 : (isAndroid ? 24 : 13);
const buttonsRef = useTemplateRef<HTMLButtonElement[] | HTMLButtonElement | null>('buttons');
const inputElement = useTemplateRef('inputElement');
const docsLink = useTemplateRef('docsLink');
const dialog = useTemplateRef<HTMLElement>('dialog');
const content = useTemplateRef<HTMLElement>('content');
const isChecked = ref(false);
const input = props.centeredMessage.input;
const now = ref(Date.now());
let animationFrame: number | null = null;

function tick() {
    now.value = Date.now();
    if (props.centeredMessage.buttons.some(b => b.availableAt && b.availableAt > now.value)) {
        animationFrame = requestAnimationFrame(tick);
    } else {
        animationFrame = null;
    }
}

const outlineShownSince = new Map<CenteredMessageButton, number>();
const catchUpDuration = 400;

function easeOut(t: number) {
    return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
}

function getProgress(button: CenteredMessageButton) {
    if (!button.availableAt || !button.availabilityDelay || (button.requireAcceptCheckbox && !isChecked.value)) {
        outlineShownSince.delete(button);
        return 100;
    }
    let shownSince = outlineShownSince.get(button);
    if (shownSince === undefined) {
        shownSince = now.value;
        outlineShownSince.set(button, shownSince);
    }
    const progress = easeOut(1 - (button.availableAt - now.value) / button.availabilityDelay);

    // When the outline appears mid-delay, ramp up from 0 to the real progress instead of jumping
    const catchUp = easeOut((now.value - shownSince) / Math.min(catchUpDuration, button.availableAt - shownSince));
    return progress * catchUp * 100;
}

watch(() => props.centeredMessage.buttons.map(b => b.availableAt), () => {
    if (animationFrame === null) {
        tick();
    }
}, { immediate: true });

onBeforeUnmount(() => {
    if (animationFrame !== null) {
        cancelAnimationFrame(animationFrame);
    }
});

onMounted(() => {
    props.centeredMessage.doHide = () => {
        close().catch(reportCaughtException('browser.components.centered_message_view'));
    };

    if (document.activeElement && (document.activeElement as any).blur) {
        (document.activeElement as any).blur();
    }
    setTimeout(() => {
        if (inputElement.value) {
            inputElement.value.focus();
            return;
        }
        focusNextButton();
    }, 200);
});

// The keyboard makes the dialog smaller after the input got the focus
useResizeObserver(dialog, () => {
    const focused = document.activeElement;
    if ((isIOS || isAndroid) && (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) && dialog.value?.contains(focused)) {
        ViewportHelper.scrollIntoView(focused, 'center').catch(console.error);
    }
});

function onClickOutside() {
    // If this is a touch device, do nothing
    if (('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || ((navigator as any).msMaxTouchPoints > 0)) {
        return;
    }
    dismiss();
}

/** The message stays open while an action runs, so its result or error is not missed. */
function isBusy() {
    return props.centeredMessage.buttons.some(b => b.loading);
}

function isDisabled(button: CenteredMessageButton) {
    return button.disabled || (isBusy() && !button.loading) || (button.requireAcceptCheckbox && !isChecked.value) || (button.requireInput && !input?.value.trim());
}

async function onClickButton(button: CenteredMessageButton) {
    if (isClosing.value) {
        return;
    }
    if (isDisabled(button)) {
        return;
    }
    if (isBusy()) {
        return;
    }
    if (button.action) {
        button.loading = true;
        try {
            await button.action();
        } catch (e) {
            errors.errorBox = new ErrorBox(e);
            button.loading = false;
            return;
        }
        errors.errorBox = null;
        button.loading = false;
    }
    await close();
}

function dismiss() {
    const closeButton = props.centeredMessage.buttons.find(b => b.type === 'secundary');
    if (!closeButton) {
        return;
    }

    onClickButton(closeButton).catch(reportCaughtException('browser.components.centered_message_view'));
}

async function close() {
    if (isClosing.value) {
        return;
    }
    isClosing.value = true;
    await pop({ force: true });
    props.centeredMessage.onClosed?.();
}

onActivated(() => {
    document.addEventListener('keydown', onKey);
});

onDeactivated(() => {
    document.removeEventListener('keydown', onKey);
});

function getButtons() {
    let buttons = buttonsRef.value;

    if (!buttons) {
        return [];
    }

    if (!Array.isArray(buttons)) {
        buttons = [buttons];
    }
    return buttons;
}

function focusNextButton() {
    // With an input, the button to confirm is disabled until something is filled in
    const buttons = getButtons().filter((b: HTMLButtonElement) => !input || !b.disabled);
    if (buttons.length === 0) {
        return;
    }

    // Find first focused button and select the next one or first one if it is the last one
    let focusedButton = buttons.findIndex((b: any) => b === document.activeElement);

    if (focusedButton === -1) {
        focusedButton = buttons.findIndex((b: any) => b.classList.contains('focus-visible'));
    }

    const isLast = focusedButton === buttons.length - 1;
    const button = isLast ? buttons[0] : buttons[focusedButton + 1];

    // Fix unreliable focus visible
    if (focusedButton !== -1 && buttons[focusedButton]) {
        buttons[focusedButton].classList.remove('focus-visible');
    }

    // The link and the input come before the buttons
    const isDocsFocused = !!docsLink.value && document.activeElement === docsLink.value;
    if (isLast && docsLink.value && !isDocsFocused) {
        docsLink.value.focus();
        return;
    }
    if ((isLast || isDocsFocused) && inputElement.value) {
        inputElement.value.focus();
        return;
    }
    button.classList.add('focus-visible');

    // And we'll remove it again on blur, once
    button.addEventListener('blur', function () {
        button.classList.remove('focus-visible');
    }, { once: true });

    button.focus();
}

function onKey(event: KeyboardEvent) {
    if (event.defaultPrevented || event.repeat) {
        return;
    }

    const key = event.key || event.keyCode;
    const closeButton = props.centeredMessage.buttons.find(b => b.type === 'secundary');

    if (key === 'Tab') {
        focusNextButton();
        event.preventDefault();
        return;
    }

    // The browser does not scroll the content while a button outside of it has the focus
    if ((key === 'PageDown' || key === 'PageUp') && content.value && !content.value.contains(document.activeElement)) {
        content.value.scrollBy({ top: content.value.clientHeight * (key === 'PageDown' ? 0.8 : -0.8) });
        return;
    }

    if (key === 'Escape' || key === 'Esc' || key === 27) {
        if (!closeButton) {
            return;
        }

        onClickButton(closeButton).catch(reportCaughtException('browser.components.centered_message_view'));
        event.preventDefault();
        return;
    }

    if (key === 'Enter' || key === 13) {
        if (document.activeElement instanceof HTMLTextAreaElement) {
            // A new line
            return;
        }
        const focused = [docsLink.value, ...getButtons()].find(b => b && b === document.activeElement);
        if (focused) {
            // Browser default
            return;
        }

        const next = getButtons().find((b: HTMLElement) => b.classList.contains('focus-visible'));
        if (next) {
            next.click();
            event.preventDefault();
            return;
        }

        // Do we have a default action?
        const defaultButton = props.centeredMessage.buttons[0];
        if (defaultButton) {
            onClickButton(defaultButton).catch(reportCaughtException('browser.components.centered_message_view'));
            event.preventDefault();
            return;
        }
    }
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use '@stamhoofd/scss/base/text-styles.scss';
@use '@stamhoofd/scss/base/glass.scss' as *;

// The room below the dialog: the safe area, or the keyboard on iOS and Android
$centered-message-bottom: var(--dialog-bottom, var(--st-safe-area-bottom, 0px));

// The middle of the screen, without the safe area
$centered-message-position: translate(calc(-50% + (var(--st-safe-area-left, 0px) - var(--st-safe-area-right, 0px)) / 2), calc(-50% + (var(--st-safe-area-top, 0px) - #{$centered-message-bottom}) / 2));

.centered-message {
    position: fixed;
    z-index: 10000;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    transform: $centered-message-position;
    @extend %style-overlay-shadow;
    border-radius: $border-radius-modals;
    background: $color-background;
    max-width: calc(100vw - 30px);
    width: 350px;

    box-sizing: border-box;
    max-height: 100vh;
    overflow: auto;
    overflow-x: hidden;

    > .header:has(> *) {
        padding-bottom: 12px;
    }

    .checkbox-container {
        padding-top: 15px;
    }

    .input-container {
        padding-top: 15px;
    }

    .diff-container {
        display: flex;
        flex-direction: column;
        gap: 15px;
        padding-top: 20px;
    }

    // The colors of a disabled button on web. iOS and Android keep the red ring around their gray button.
    .button-progress-outline {
        &.primary, &.secundary {
            color: $color-gray-2;
        }

        &.destructive {
            color: $color-error;

            .progress-outline-svg > rect.bar {
                opacity: 0.4;
            }
        }
    }

    &.few-buttons {

        @media (max-width: 551px) {
            padding: 20px;

            .buttons {
                display: flex;
                flex-direction: column;
                gap: 7px;
                padding-top: 20px;
            }
        }

        @media (min-width: 550px) {
            width: 550px;
            padding: 30px 40px;

            .buttons {
                border-top: $border-width-thin solid $color-border-shade;
                padding: 15px 40px 15px 40px;
                margin: 25px -40px -30px -40px;
                display: flex;
                flex-wrap: wrap;
                justify-content: flex-start;
                flex-direction: row-reverse;
                gap: 7px;
            }

        }
    }

    &.multiple-buttons {
        padding: 20px;

        .buttons {
            display: flex;
            flex-direction: column;
            gap: 7px;
            padding-top: 20px;

            > * {
                max-width: none;
            }
        }
    }

    .buttons.multiple-buttons {
        display: flex;
        flex-direction: column;
        justify-items: stretch;
        align-items: stretch;
        gap: 7px;
        padding-top: 20px;
    }

    > *:first-child {
        margin-top: 10px;
    }

    > .header > img {
        display: block;
    }

    > h1 {
        padding-bottom: 10px;
        text-align: left;
        @extend %style-title-2;
    }

    > .message-content > p {
        @extend %style-description-small;
        white-space: pre-wrap;
    }
}

.centered-message-container {
    position: fixed;
    z-index: 10000;
    left: 0;
    top: 0;
    bottom: 0;
    right: 0;
    background: rgba(0, 0, 0, 0.3);
    opacity: 1;

    @media (prefers-color-scheme: dark) {
        background: rgba(8, 8, 8, 0.7);
    }

    &.show-enter-active {
        transition: opacity 0.30s;

        > .centered-message  {
            transition: transform 0.30s cubic-bezier(0.0, 0.0, 0.2, 1);
        }
    }

    &.show-leave-active {
        transition: opacity 0.25s;

        > .centered-message  {
            transition: transform 0.25s cubic-bezier(0.4, 0.0, 1, 1);
        }
    }

    &.show-enter-from, &.show-leave-to /* .fade-leave-active below version 2.1.8 */ {
        // Instant appearing context menu! (only leave animation)
        opacity: 0;

        > .centered-message  {
            @media (not (prefers-reduced-motion)) {
                transform: translate(-50%, 50vh);
            }

        }
    }
}

// The colors of buttons that are only text. Both systems use lighter colors in dark mode.
$platform-dialog-primary: color-mix(in srgb, #{$color-primary}, white calc(var(--is-dark-mode, 0) * 40%));
$platform-dialog-error: color-mix(in srgb, #{$color-error}, white calc(var(--is-dark-mode, 0) * 25%));

// iOS: the glass alert of iOS 26, with capsules as buttons
.centered-message-container.ios {
    background: rgba(0, 0, 0, calc(0.2 + var(--is-dark-mode, 0) * 0.3));

    > .centered-message {
        width: 320px;
        max-height: calc(100% - 40px - var(--st-safe-area-top, 0px) - #{$centered-message-bottom});
        padding: 22px 16px 16px;
        border-radius: 34px;
        @include ios-glass(94%);
        -webkit-backdrop-filter: blur(20px) saturate(180%);
        backdrop-filter: blur(20px) saturate(180%);
        // The rim is a shadow, because an :after would scroll along when the whole dialog scrolls
        box-shadow:
            inset 0 0 0 0.5px rgba(255, 255, 255, calc(1 - var(--is-dark-mode, 0) * 0.85)),
            0 0 0 0.5px rgba(0, 0, 0, 0.08),
            0 10px 40px 0 rgba(0, 0, 0, 0.12);

        // The text lies deeper than the buttons and the input
        > .header, > h1, > .message-content > :is(p, .diff-container, .checkbox-container) {
            margin-left: 14px;
            margin-right: 14px;
        }

        > .header:has(> *) {
            padding-bottom: 8px;
        }

        > h1 {
            padding-bottom: 7px;
            color: $ios-glass-label;
            font-size: 17px;
            line-height: 1.25;
        }

        > .message-content > p {
            font-size: 15px;
            line-height: 1.3;
        }

        // Two buttons share a row, with the main action on the right. If a text does not fit, they are below each other
        // with the main action on top.
        .buttons {
            display: flex;
            flex-flow: row-reverse wrap;
            gap: 8px;
            padding-top: 20px;

            > .loading-button {
                flex: 1 1 calc(50% - 4px);
                min-width: fit-content;
                max-width: none;
            }

            &.multiple-buttons {
                flex-flow: column nowrap;

                > .loading-button {
                    flex: none;
                }
            }
        }

        .buttons .button {
            min-height: 48px;
            padding: 8px 16px;
            border-radius: 24px;
            background-image: none;
            font-size: 17px;
            font-weight: $font-weight-medium;
            line-height: 1.25;

            &:active {
                transform: none;
            }

            &.secundary, &.destructive {
                background-color: color-mix(in srgb, #{$color-dark} 10%, transparent);

                &:active:not(:disabled, .disabled) {
                    background-color: color-mix(in srgb, #{$color-dark} 20%, transparent);
                }
            }

            &.secundary {
                color: $ios-glass-label;
            }

            &.destructive {
                @include color-on-background($platform-dialog-error);
            }

            &:disabled, &.disabled {
                background-color: color-mix(in srgb, #{$color-dark} 6%, transparent);
                color: color-mix(in srgb, #{$color-dark} 30%, transparent);
                opacity: 1;
            }
        }
    }
}

// Android: the basic dialog of Material 3, with text buttons
.centered-message-container.android {
    background: rgba(0, 0, 0, calc(0.32 + var(--is-dark-mode, 0) * 0.28));

    > .centered-message {
        width: 560px;
        max-width: min(560px, calc(100% - 48px));
        max-height: calc(100% - 48px - var(--st-safe-area-top, 0px) - #{$centered-message-bottom});
        padding: 24px;
        border-radius: 28px;
        @include raised-surface;
        // Surface container high
        --dialog-surface: #{$color-background-shade};
        background: $color-background-shade;

        // An icon of 24px is centered, together with the headline
        > .header:has(> *) {
            display: flex;
            justify-content: center;
            padding-bottom: 16px;
            // The secondary color of Material 3: gray with a bit of the primary color
            color: color-mix(in srgb, #{$platform-dialog-primary} 12%, #{$color-gray-text});

            + h1 {
                text-align: center;
            }
        }

        // Headline small
        > h1 {
            padding-bottom: 16px;
            font-size: 24px;
            font-weight: $font-weight-default;
            line-height: 32px;
        }

        // Body medium
        > .message-content > p {
            font-size: 14px;
            line-height: 20px;
        }

        // At the end of the row, with the main action last. If the buttons do not fit, they are below each other with
        // the main action on top. The texts, not the touch areas, align with the content.
        .buttons {
            display: flex;
            flex-flow: row-reverse wrap;
            gap: 8px;
            margin: 0 -12px;
            padding-top: 24px;

            > .loading-button {
                max-width: 100%;
            }

            &.multiple-buttons {
                flex-flow: column nowrap;
                align-items: flex-end;
            }
        }

        .buttons .button {
            position: relative;
            min-height: 40px;
            padding: 9px 11px;
            border-radius: 20px;
            background: none;
            @include color-on-background($platform-dialog-primary);
            // Label large
            font-size: 14px;
            font-weight: $font-weight-semibold;
            line-height: 20px;
            text-align: right;

            // Together with the gap, a touch area of 48px
            overflow: visible;

            &::after {
                content: '';
                position: absolute;
                inset: -5px;
            }

            // The main action stands out a little
            &.secundary {
                font-weight: $font-weight-medium;
            }

            &.destructive {
                @include color-on-background($platform-dialog-error);
            }

            // The state layer
            &:active:not(:disabled, .disabled) {
                transform: none;
                background: color-mix(in srgb, currentColor 12%, transparent);
            }

            @media (hover: hover) {
                &:hover:not(:active, :disabled, .disabled) {
                    background: color-mix(in srgb, currentColor 8%, transparent);
                }
            }

            &:disabled, &.disabled {
                color: color-mix(in srgb, #{$color-dark} 38%, transparent);
                opacity: 1;
            }
        }
    }
}

.centered-message-container:is(.ios, .android) {
    --dialog-bottom: max(var(--st-safe-area-bottom, 0px), var(--keyboard-height, 0px));

    > .centered-message {
        display: flex;
        flex-direction: column;

        > * {
            flex-shrink: 0;
        }

        > .header {
            margin-top: 0;
        }

        // Without a description, the buttons follow the title
        > h1:has(+ .message-content > p:empty) {
            padding-bottom: 0;
        }

        > .message-content {
            flex-shrink: 1;
            min-height: 0;
            overflow: hidden auto;
            // Room for the border of a focused input, which would be cut off
            margin: 0 -4px -4px;
            padding: 0 4px 4px;

            // An input stays visible when the keyboard leaves hardly any room, such as on a tablet in landscape
            &:has(> .input-container) {
                min-height: 60px;
            }

            // A phone in landscape has no room for the title and the buttons next to the content: the whole dialog scrolls
            @media (max-height: 500px) {
                flex-shrink: 0;
                overflow: visible;
            }
        }

        // $platform-dialog-primary and $platform-dialog-error are already lighter in dark mode
        .buttons, > .message-content > p > .inline-link {
            --on-background-lighten: 0;
        }

        > .message-content > p > .inline-link {
            @include color-on-background($platform-dialog-primary);
        }

        .buttons .button {
            // A link button is as high as the others
            box-sizing: border-box;
            border-color: transparent;
            box-shadow: none;

            // The first button gets the focus when the dialog opens: only visible on devices with a keyboard
            @media (any-hover: hover) and (any-pointer: fine) {
                &.focus-visible:not(:disabled), &:focus-visible {
                    @include color-on-background($platform-dialog-primary, --ring-color);
                    box-shadow: 0 0 0 2px var(--dialog-surface, #{$color-background}), 0 0 0 4px var(--ring-color);
                }
            }
        }
    }

    // The backdrop fades with its color: opacity on the container would switch off the blur of the glass.
    // Not on the -active classes: those are removed after 300ms, before the animation of iOS ends.
    transition: background-color var(--dialog-duration) var(--dialog-easing);

    > .centered-message {
        transition: opacity var(--dialog-duration) var(--dialog-easing), transform var(--dialog-duration) var(--dialog-easing);
    }

    &.show-enter-from, &.show-leave-to {
        opacity: 1;
        background-color: transparent;

        > .centered-message {
            transform: $centered-message-position;
            opacity: 0;
        }
    }
}

// Measured on the alert of iOS 26: a spring without bounce (stiffness 522, damping 45.7), approached by this curve.
// The alert shrinks to its size when it appears, and only fades when it disappears.
.centered-message-container.ios {
    --dialog-duration: 0.4s;
    --dialog-easing: cubic-bezier(0.29, 0.49, 0.03, 1);

    @media not (prefers-reduced-motion) {
        &.show-enter-from > .centered-message {
            transform: $centered-message-position scale(1.2);
        }
    }
}

// The dialog animation of Android itself (popup_enter_material and popup_exit_material): it slides up when it appears,
// and a bit further when it disappears
.centered-message-container.android {
    --dialog-duration: 0.22s;
    --dialog-easing: cubic-bezier(0.2, 0, 0, 1);

    &.show-leave-active {
        --dialog-duration: 0.15s;
        --dialog-easing: cubic-bezier(0.3, 0, 1, 1);
    }

    @media not (prefers-reduced-motion) {
        &.show-enter-from > .centered-message {
            transform: translateY(20px) $centered-message-position;
        }

        &.show-leave-to > .centered-message {
            transform: translateY(-10px) $centered-message-position;
        }
    }
}

</style>
