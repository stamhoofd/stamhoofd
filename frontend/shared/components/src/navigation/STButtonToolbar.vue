<template>
    <div class="st-button-toolbar" :class="{ floating, ios: isIOS, android: isAndroid }">
        <template v-if="floating">
            <div v-if="$slots.default">
                <slot />
            </div>
            <div v-if="$slots.right">
                <slot name="right" />
            </div>
            <div v-if="$slots.main" class="main-button">
                <slot name="main" />
            </div>
        </template>
        <div v-else>
            <slot />
            <slot name="right" />
            <div v-if="$slots.main" class="main-button">
                <slot name="main" />
            </div>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { useIsAndroid, useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import { useHideTabBar } from '../containers/TabBarController.vue';

useHideTabBar();

defineSlots<{
    /** The actions of the view, as icon buttons. */
    default?(): any;
    /** An action that stays apart from the others at the right, such as the button that opens a menu with more actions. */
    right?(): any;
    /** The main button of the view, with text: a pill at the right, next to the icon buttons. */
    main?(): any;
}>();

// On iOS and Android the buttons float above the content: the actions in one group, the right slot in its own group
const isIOS = useIsIOS();
const isAndroid = useIsAndroid();
const floating = isIOS || isAndroid;
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/glass.scss" as *;

.st-button-toolbar {
    margin: 0;
    margin-bottom: calc(-1 * var(--st-vertical-padding, 40px));
    margin-bottom: calc(-1 * var(--st-vertical-padding, 40px) - var(--st-safe-area-bottom, 0px));
    padding-top: var(--st-vertical-padding, 20px);

    > div {
        flex-shrink: 0;
        height: 60px;

        .popup & {
            // Smaller inside a popup
            height: 45px;
        }
        box-sizing: content-box;
        border-top: $border-width-thin solid $color-border-shade;
        padding-bottom: var(--st-safe-area-bottom, 0px);

        margin: 0;

        background: $color-background-shade;

        display: flex;
        flex-direction: row;
        align-items: stretch;

        position: sticky;
        bottom: 0;

        > .button, > .upload-button {
            flex-grow: 1;

            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            height: auto;
            line-height: 1;
            position: relative;
            overflow: visible;

            > span {
                margin-bottom: 4px;
            }

            &.is-active {
                @include color-on-background($color-primary);
            }

            > .style-bubble {
                background: $color-error;
                position: absolute;
                left: 50%;
                bottom: 50%;
                transform: translate(6px, 0);
            }
        }

        > .main-button {
            align-self: center;
            padding: 0 15px;
        }
    }
}

// iOS and Android: the buttons float above the content, in groups. A view (st-view.scss) lays the toolbar over the end
// of its main element, and keeps room for it there.
.st-button-toolbar.floating {
    // Only the groups catch clicks: the content below the toolbar stays reachable
    pointer-events: none;
    box-sizing: border-box;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 8px;
    padding: 0 var(--st-horizontal-padding, 20px) calc(var(--st-safe-area-bottom, 0px) + 16px);
    // The height that a view keeps free for it
    min-height: calc(88px + var(--st-safe-area-bottom, 0px));

    > div {
        position: relative;
        bottom: auto;
        box-sizing: border-box;
        flex-shrink: 1;
        align-items: center;
        min-width: 0;
        max-width: 100%;
        border: 0;
        pointer-events: auto;

        // Separators take room that the group does not have
        > hr {
            display: none;
        }

        // Wrappers around a button, such as an upload or loading button, take the size of that button
        > *, .loading-button, .loading-button > div:first-child {
            display: flex;
            flex: 0 1 auto;
            min-width: 0;
            max-width: none;
            margin: 0;
            padding: 0;
        }

        // Every button has the same size, with an icon of 24px in the middle
        // They get narrower when the group does not fit on a small phone.
        .button {
            display: flex;
            flex: 0 1 auto;
            min-width: 0;
            align-items: center;
            justify-content: center;
            margin: 0;
            padding: 0;
            background: none;
            box-shadow: none;
            line-height: 1;
            transition: background-color 0.2s;

            &:hover {
                opacity: 1;
            }

            &:after {
                display: none;
            }

            > .icon {
                width: 24px;
                height: 24px;
                margin: 0;
                font-size: 24px;

                &:before {
                    font-size: 24px;
                }
            }
        }
    }

    > .main-button {
        height: auto;
        // Overrides the extra padding that st-view.scss gives the content of a toolbar
        padding: 0;
        background: none;
        // Also at the right without icon buttons
        margin-left: auto;
    }

    // iOS: glass capsules, the actions at the bottom left and the right slot at the bottom right
    &.ios {
        // The content fades out behind the buttons
        background: linear-gradient(
            to bottom,
            transparent,
            color-mix(in srgb, var(--color-current-background, #{$color-background}) 80%, transparent)
        );

        > div:not(.main-button) {
            height: 48px;
            padding: 0 4px;
            gap: 4px;
            border-radius: 24px;
            @include ios-glass(60%);
            // A strong blur: a bar covers text, which stays out of the way without hiding the content below
            -webkit-backdrop-filter: blur(20px) saturate(180%);
            backdrop-filter: blur(20px) saturate(180%);
            transition: opacity 0.2s, scale 0.3s cubic-bezier(0.2, 0.9, 0.3, 1.1);

            // A menu grows out of the glass around its button, so that glass is gone until the menu closes
            &:has(> :only-child):has(.open-context-menu) {
                opacity: 0;
                scale: 0.25;
            }

            &:after {
                @include ios-glass-rim;
            }

            .button {
                width: 44px;
                height: 40px;
                border-radius: 20px;
                color: $ios-glass-label;
                z-index: 1;

                &:active:not(:disabled) {
                    background: color-mix(in srgb, #{$color-dark} 8%, transparent);
                }

                &.enabled, &.is-active {
                    @include color-on-background($color-primary);
                }

                &:disabled {
                    color: $color-gray-2;
                }
            }
        }
    }

    // Android: the floating toolbar of Material 3, centered. The right slot is a group of its own next to it.
    &.android {
        justify-content: center;
        padding-bottom: calc(var(--st-safe-area-bottom, 0px) + 12px);

        > .main-button {
            // 56px high, in the middle of the toolbar of 64px next to it
            margin: 0 0 4px;

            // On its own it is a floating action button, at the end of the screen
            &:only-child {
                margin-left: auto;
            }
        }

        // A container of 64px with 8px around buttons of 48px, 4px apart
        > div:not(.main-button) {
            height: 64px;
            padding: 0 8px;
            gap: 4px;
            border-radius: 32px;
            background: $color-background-shade;
            box-shadow:
                0 1px 2px 0 rgba(0, 0, 0, 0.2),
                0 3px 8px 1px rgba(0, 0, 0, 0.12);

            // A touch area of 48px. The state shows as a circle of 40px: the ring has the color of the container.
            .button {
                width: 48px;
                height: 48px;
                border-radius: 24px;
                color: $color-gray-4;
                box-shadow: inset 0 0 0 4px $color-background-shade;

                &:active:not(:disabled) {
                    background: color-mix(in srgb, #{$color-dark} 10%, transparent);
                }

                &.enabled, &.is-active {
                    background: $color-primary-light;
                    color: $color-primary-dark;
                }

                &:disabled {
                    color: $color-gray-2;
                }
            }
        }
    }
}
</style>
