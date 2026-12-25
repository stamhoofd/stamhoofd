<template>
    <nav class="st-tab-bar" :class="{ hidden, ios: isIOS, android: isAndroid }" :aria-label="label" :inert="hidden">
        <div class="st-tab-bar-container">
            <button
                v-for="item in items"
                :key="item.id"
                class="st-tab-bar-item"
                :class="{ selected: item.id === selected }"
                type="button"
                data-testid="tab-button"
                :data-tab-id="item.id"
                :aria-current="item.id === selected ? 'page' : undefined"
                @click="emit('select', item.id, $event)"
            >
                <span class="st-tab-bar-item-content">
                    <span class="st-tab-bar-item-icon">
                        <STIcon :name="item.icon" />
                        <span v-if="item.badge" class="st-tab-bar-item-badge">{{ item.badge }}</span>
                    </span>
                    <span class="st-tab-bar-item-label">{{ item.label }}</span>
                </span>
            </button>
        </div>
    </nav>
</template>

<script setup lang="ts">
import { useIsAndroid, useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import STIcon from '../typography/STIcon.vue';

export type STTabBarItem = {
    id: string;
    /** Already translated. */
    label: string;
    /** Icon name from the Stamhoofd icon set. */
    icon: string;
    /** Short text in the corner of the icon, such as a number of unread items. */
    badge?: string;
};

withDefaults(defineProps<{
    items: STTabBarItem[];
    /** The id of the selected item. */
    selected?: string | null;
    /** Moves the bar out of the window, e.g. while a view shows its own toolbar at the bottom. */
    hidden?: boolean;
    /** Accessible name of the navigation landmark. */
    label?: string;
}>(), {
    selected: null,
    hidden: false,
    label: undefined,
});

const emit = defineEmits<{
    /** Also emitted for the selected item, e.g. to scroll its view to the top. */
    select: [id: string, event: MouseEvent];
}>();

const isIOS = useIsIOS();
const isAndroid = useIsAndroid();
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables.scss' as *;
@use '@stamhoofd/scss/base/glass.scss' as *;

// The bar is fixed to the bottom of the window. It takes 80px above the safe area. On Android it takes 64px, above the
// safe area or at least 8px: the parent keeps that room free.
.st-tab-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 1000;
    box-sizing: content-box;
    height: 80px;
    padding-bottom: var(--st-safe-area-bottom, 0px);
    background: color-mix(in srgb, #{$color-background} 70%, transparent);
    -webkit-backdrop-filter: blur(10px);
    backdrop-filter: blur(10px);
    user-select: none;
    -webkit-user-select: none;
    transition:
        transform 0.2s,
        opacity 0.2s;

    &.hidden {
        opacity: 0;
        transform: translateY(100%);
        pointer-events: none;
    }
}

.st-tab-bar-container {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
    height: 100%;
}

.st-tab-bar-item {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    color: $color-gray-4;
    font: inherit;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;

    &.selected {
        @include color-on-background($color-primary);
    }

    &:focus-visible {
        outline: 2px solid $color-primary;
        outline-offset: -4px;
        border-radius: $border-radius;
    }
}

.st-tab-bar-item-content {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    min-width: 0;
    max-width: 100%;
    transition: opacity 0.2s;
}

@media (hover: hover) {
    .st-tab-bar:not(.ios, .android) .st-tab-bar-item:hover .st-tab-bar-item-content {
        opacity: 0.5;
        transition: opacity 0s;
    }
}

.st-tab-bar-item-icon {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
}

.st-tab-bar-item-label {
    max-width: 100%;
    overflow: hidden;
    font-size: 12px;
    font-weight: $font-weight-semibold;
    line-height: 1;
    text-overflow: ellipsis;
    white-space: nowrap;

    @media (max-width: 350px) {
        font-size: 11px;
    }
}

.st-tab-bar-item-badge {
    position: absolute;
    left: 50%;
    top: 0;
    box-sizing: border-box;
    height: 16px;
    min-width: 16px;
    padding: 0 4px;
    border-radius: 8px;
    background: $color-error;
    color: white;
    font-size: 11px;
    font-weight: $font-weight-bold;
    line-height: 16px;
    text-align: center;
    transform: translate(4px, -30%);
}

// iOS: a glass capsule that floats above the content
.st-tab-bar.ios {
    background: none;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    // Only the capsule catches clicks
    pointer-events: none;

    // The content fades out behind the capsule
    &:before {
        content: '';
        position: absolute;
        inset: 0;
        z-index: -1;
        background: linear-gradient(
            to bottom,
            transparent,
            color-mix(in srgb, var(--color-current-background, #{$color-background}) 80%, transparent)
        );
    }

    .st-tab-bar-container {
        position: absolute;
        left: 50%;
        // Partly inside the safe area, like the tab bar of iOS
        bottom: max(12px, calc(var(--st-safe-area-bottom, 0px) - 12px));
        box-sizing: border-box;
        display: flex;
        width: calc(100% - 40px);
        max-width: 460px;
        height: 62px;
        padding: 4px;
        border-radius: 31px;
        transform: translateX(-50%);
        pointer-events: auto;
        @include ios-glass(60%);
        // A strong blur: a bar covers text, which stays out of the way without hiding the content below
        -webkit-backdrop-filter: blur(20px) saturate(180%);
        backdrop-filter: blur(20px) saturate(180%);

        &:after {
            @include ios-glass-rim;
        }
    }

    .st-tab-bar-item {
        position: relative;
        z-index: 1;
        flex: 1 1 0;
        border-radius: 27px;
        color: $ios-glass-label;
        transition: background-color 0.2s;

        // The selected item lies a little deeper in the glass
        &.selected {
            background: color-mix(in srgb, #{$color-dark} 8%, transparent);
            @include color-on-background($color-primary);
        }

        &:active:not(.selected) {
            background: color-mix(in srgb, #{$color-dark} 4%, transparent);
        }
    }

    .st-tab-bar-item-content {
        gap: 3px;
        padding: 0 6px;
    }

    .st-tab-bar-item-label {
        font-size: 10px;
        font-weight: $font-weight-semibold;
        line-height: 12px;
    }
}

// Android: the navigation bar of Material 3 (Expressive), with the sizes of its design tokens
.st-tab-bar.android {
    height: 64px;
    // Room below the labels when the system has no bar of its own there
    padding-bottom: max(var(--st-safe-area-bottom, 0px), 8px);
    background: $color-background-shade;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;

    // On surface variant
    .st-tab-bar-item {
        color: $color-dark-lighter;

        &:focus-visible {
            outline: none;
        }
    }

    .st-tab-bar-item-content {
        gap: 4px;
    }

    // The active indicator: a pill of 56 by 32px around the icon of 24px
    .st-tab-bar-item-icon {
        width: 56px;
        height: 32px;
        border-radius: 16px;
        transition: background-color 0.2s;
    }

    .st-tab-bar-item:active .st-tab-bar-item-icon,
    .st-tab-bar-item:focus-visible .st-tab-bar-item-icon {
        background: color-mix(in srgb, #{$color-dark} 10%, transparent);
    }

    // Secondary container, with the icon in on secondary container
    .st-tab-bar-item.selected .st-tab-bar-item-icon {
        background: $color-primary-light;
        color: $color-primary-dark;
    }

    // Label medium. The label of the selected item keeps its color: only the icon and the indicator change.
    // Our font is wider than the font of Material 3, so the letters are closer together to keep room between the labels.
    .st-tab-bar-item-label {
        font-size: 12px;
        font-weight: $font-weight-medium;
        line-height: 16px;
        letter-spacing: -0.3px;
    }

    .st-tab-bar-item-badge {
        left: 50%;
        top: 2px;
        transform: translate(2px, 0);
    }

    // Medium windows and wider: the label next to the icon, and the indicator of 40px high around both
    @media (min-width: 600px) {
        // The items are centered: 3 items take at least 60% of the bar, and every extra item 10% more. An item with a
        // long label grows, up to its share of the whole bar.
        .st-tab-bar-container {
            display: flex;
            justify-content: center;

            @for $count from 1 through 6 {
                &:has(> :nth-child(#{$count}):last-child) > .st-tab-bar-item {
                    min-width: calc(10% * #{$count + 3} / #{$count});
                    max-width: calc(100% / #{$count});
                }
            }
        }

        // More than six items share the bar
        .st-tab-bar-item {
            flex: 0 1 auto;
        }

        .st-tab-bar-item-content {
            flex-direction: row;
            gap: 4px;
            height: 40px;
            padding: 0 16px;
            border-radius: 20px;
            transition: background-color 0.2s;
        }

        .st-tab-bar-item .st-tab-bar-item-icon,
        .st-tab-bar-item.selected .st-tab-bar-item-icon,
        .st-tab-bar-item:active .st-tab-bar-item-icon,
        .st-tab-bar-item:focus-visible .st-tab-bar-item-icon {
            width: auto;
            height: auto;
            background: none;
        }

        .st-tab-bar-item:active .st-tab-bar-item-content,
        .st-tab-bar-item:focus-visible .st-tab-bar-item-content {
            background: color-mix(in srgb, #{$color-dark} 10%, transparent);
        }

        .st-tab-bar-item.selected .st-tab-bar-item-content {
            background: $color-primary-light;
        }

        .st-tab-bar-item.selected .st-tab-bar-item-icon {
            color: $color-primary-dark;
        }

        .st-tab-bar-item-badge {
            left: 100%;
            top: 0;
            transform: translate(-8px, -30%);
        }
    }
}
</style>
