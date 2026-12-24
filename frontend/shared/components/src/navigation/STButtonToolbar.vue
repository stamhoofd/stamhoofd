<template>
    <div class="st-button-toolbar" :class="{ floating: isIOS || isAndroid, ios: isIOS, android: isAndroid }">
        <div>
            <slot />
        </div>
    </div>
</template>

<script lang="ts" setup>
import { useIsAndroid, useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import { useHideTabBar } from '../containers/TabBarController.vue';

useHideTabBar();

// On iOS and Android the buttons float above the content, in one group
const isIOS = useIsIOS();
const isAndroid = useIsAndroid();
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
                color: $color-primary;
            }

            > .style-bubble {
                background: $color-error;
                position: absolute;
                left: 50%;
                bottom: 50%;
                transform: translate(6px, 0);
            }
        }
    }
}

// iOS and Android: the buttons float above the content, in one group. A view (st-view.scss) lays the toolbar over the
// end of its main element, and keeps room for it there.
.st-button-toolbar.floating {
    // Only the group catches clicks: the content below the toolbar stays reachable
    pointer-events: none;
    box-sizing: border-box;
    display: flex;
    align-items: flex-end;
    padding: 0 var(--st-horizontal-padding, 20px) calc(var(--st-safe-area-bottom, 0px) + 16px);
    // The same height as a floating STToolbar
    min-height: calc(88px + var(--st-safe-area-bottom, 0px));

    > div {
        position: relative;
        bottom: auto;
        box-sizing: border-box;
        flex-shrink: 1;
        min-width: 0;
        max-width: 100%;
        border: 0;
        pointer-events: auto;

        > .button, > .upload-button {
            flex-grow: 0;
            flex-shrink: 0;
            margin: 0;

            > span {
                margin-bottom: 0;
            }
        }

        > .button, > .upload-button > .button {
            transition: background-color 0.2s;

            &:hover {
                opacity: 1;
            }

            &:after {
                display: none;
            }
        }
    }

    // iOS: a glass capsule at the bottom left
    &.ios {
        // The content fades out behind the buttons
        background: linear-gradient(
            to bottom,
            transparent,
            color-mix(in srgb, var(--color-current-background, #{$color-background}) 80%, transparent)
        );

        > div {
            height: 48px;
            padding: 0 4px;
            gap: 2px;
            border-radius: 24px;
            align-items: center;
            @include ios-glass(92%);
            // More blur than a button: a bar covers text
            -webkit-backdrop-filter: blur(24px) saturate(180%);
            backdrop-filter: blur(24px) saturate(180%);

            &:after {
                @include ios-glass-rim;
            }

            > .button, > .upload-button > .button {
                width: 44px;
                height: 40px;
                border-radius: 20px;
                color: $ios-glass-label;
                background: none;
                box-shadow: none;
                z-index: 1;

                &:active:not(:disabled) {
                    background: color-mix(in srgb, #{$color-dark} 8%, transparent);
                }

                &.enabled, &.is-active {
                    color: $color-primary;
                }

                &:disabled {
                    color: $color-gray-2;
                }
            }
        }
    }

    // Android: the floating toolbar of Material 3, centered
    &.android {
        justify-content: center;
        padding-bottom: calc(var(--st-safe-area-bottom, 0px) + 12px);

        > div {
            height: 64px;
            padding: 0 8px;
            gap: 4px;
            border-radius: 32px;
            align-items: center;
            background: $color-background-shade;
            box-shadow:
                0 1px 3px 0 rgba(0, 0, 0, 0.3),
                0 4px 8px 3px rgba(0, 0, 0, 0.15);

            > .button, > .upload-button > .button {
                width: 48px;
                height: 48px;
                border-radius: 24px;
                color: $color-gray-4;
                background: none;
                box-shadow: none;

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
