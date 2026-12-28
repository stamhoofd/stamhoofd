<template>
    <span
        v-if="kind"
        class="st-thumbnail"
        :data-size="resolvedSize"
        :data-kind="kind"
        :data-variant="variant"
        :data-fit="fit"
        :data-icon-size="iconSize"
        :data-radius="radius"
        :data-filled="filled ? '' : undefined"
        :data-initials-size="initialsSize"
        :data-colored="hueAndSaturation ? '' : undefined"
        :data-stacked="stack ? '' : undefined"
        :data-larger-on-touch="largerOnTouch ? '' : undefined"
        :data-hover-icon="hoverIcon ? '' : undefined"
        :data-loading="loading ? '' : undefined"
        :style="colorStyle"
    >
        <picture v-if="kind === 'image'" class="picture">
            <source v-if="srcDark" :srcset="srcDark" media="(prefers-color-scheme: dark)">
            <img class="image" :src="src" :srcset="srcset" alt="" @error="onError">
        </picture>
        <!-- Decorative like an image: the letters are generated content, so they are not part of the text of a name or pill beside them -->
        <span v-else-if="kind === 'initials'" class="initials" aria-hidden="true" :data-initials="visibleInitials" :data-length="visibleInitials.length" />
        <span v-else-if="svg" class="fallback-icon own-icon">
            <STSvgIcon :svg="svg" />
        </span>
        <!-- Small is the 16 px of a medium thumbnail, with the bold glyph of an icon that has one, like the other small icons in a list -->
        <STIcon v-else class="fallback-icon" :name="icon!" :size="resolvedSize === 'medium' ? 'small' : undefined" />
        <!-- Below the badge, which stays readable -->
        <span v-if="loading || hoverIcon" class="overlay">
            <STSpinner v-if="loading" :size="resolvedSize === 'large' ? undefined : 'small'" />
            <STIcon v-else :name="hoverIcon!" :size="iconSize === 'large' ? 'large' : 'small'" />
        </span>
        <template v-if="resolvedSize === 'large'">
            <span v-if="count !== undefined && count !== null" class="count">
                <STCountBadge :count="count" size="small" />
            </span>
            <span v-else-if="badgeIcons.length" class="badge" :data-size="badgeSize ?? 'small'" :data-outlined="badgeOutlined ? '' : undefined">
                <STIcon
                    v-for="(badgeIcon, index) of badgeIcons"
                    :key="index"
                    :data-badge-color="badgeIcon.variant === 'gray' ? 'gray' : undefined"
                    :name="badgeIcon.icon"
                    :variant="badgeIcon.variant === 'gray' ? undefined : badgeIcon.variant"
                    :size="badgeSize ?? 'small'"
                    :outlined="badgeSize !== 'medium' || badgeOutlined"
                />
            </span>
            <span v-else-if="progress" class="progress">
                <STProgressRing :progress="progress" :radius="8" :stroke="3" :border-width="2" />
            </span>
        </template>
    </span>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import STProgressRing from '../feedback/STProgressRing.vue';
import STSpinner from '../feedback/STSpinner.vue';
import type { IconVariant } from './IconVariant.ts';
import STCountBadge from './STCountBadge.vue';
import STIcon from './STIcon.vue';
import STSvgIcon from './STSvgIcon.vue';
import type { ThumbnailBadge } from './ThumbnailBadge.ts';
import type { ThumbnailSize } from './useThumbnailStack.ts';
import { useThumbnailStack } from './useThumbnailStack.ts';

const props = defineProps<{
    /** Image URL. */
    src?: string;
    /** Sources for other pixel densities, in the format of the srcset attribute of img. */
    srcset?: string;
    /** URL of the image in dark mode, such as a light logo for a dark background. */
    srcDark?: string;
    /** One to three letters, shown on a colored square when there is no image (or it fails to load). Small and medium show the first two letters, so a group has the same letters at every size. */
    initials?: string;
    /** Size of the initials at large size: medium (at most 14 px for one or two letters, the default) or small (two letters are as small as three, like the initials of an organization). */
    initialsSize?: 'small' | 'medium';
    /** Hex color (#rrggbb) of the resource, such as the color of an organization. The square behind the initials or icon gets its hue. An icon gets the color itself, with the contrast correction of the theme. Omit to use the primary color. */
    color?: string | null;
    /** Icon from the Stamhoofd icon set, shown when there is no image and no initials. Without background at small and medium, light gray or dark with the gray variant; on a colored square at large. */
    icon?: string;
    /** Markup of an own svg icon. Replaces icon and looks the same: its shapes get the color of the thumbnail. */
    svg?: string;
    /** Size of the icon at large size: medium (20 px, the default, like the former IconContainer) or large (24 px, like the legacy payment method icons). Both are smaller on narrow screens, like the legacy avatars. */
    iconSize?: 'medium' | 'large';
    /** Color of the square behind the initials, a large icon or a contained image, and of the badge. Defaults to primary (or the hue of color), but the badge on a photo is dark gray without a variant. White adds a light shadow, also around a photo, like the legacy white avatars. Transparent shows a large icon in the primary color (or in color) without a square. */
    variant?: IconVariant | 'gray' | 'white' | 'transparent';
    /** A square in the color of the variant behind a small or medium icon, like at large size. For icons that do not stand before a name. In an STThumbnailStack it overlaps like an image. */
    filled?: boolean;
    /** How the image fills the square. Cover (the default) fills the whole square. Contain shows the whole image smaller (24 px at large size), with a margin of the variant color around it, such as the logo of a payment method. Full shows the whole image as large as the square allows, such as a wide logo. The color of a variant shows around it, except for white. */
    fit?: 'cover' | 'contain' | 'full';
    /** Corner radius at large size: scaled (a quarter of the width, the default) or fixed (always 9 px, like the legacy photos and logos). They only differ where the square is not 36 px, such as on phones and in menus. Circle is for people, at every size. */
    radius?: 'scaled' | 'fixed' | 'circle';
    /** Icon in the bottom right corner, such as a status or a waiting list, with an outline in the background color and the bold variant of the icon where there is one. Only shown at large size. */
    badge?: string;
    /** Color of the badge icon. Defaults to the color of the variant. Gray is the light gray of a pending status. */
    badgeVariant?: IconVariant | 'gray';
    /** Several badge icons, stacked from top to bottom in the corner, such as the type and the status of a payment. Replaces badge and badgeVariant. */
    badges?: ThumbnailBadge[];
    /** Small (16 px, the default, with an outline and the bold variant of the icon) or medium (20 px on a circle in the background color, like the legacy status icons of a payment mandate). */
    badgeSize?: 'small' | 'medium';
    /** An outline instead of the circle around a medium badge. A small badge always has the outline. */
    badgeOutlined?: boolean;
    /** Number in the bottom right corner, such as the quantity of an item. Replaces the badge icon. Only shown at large size. */
    count?: number | null;
    /** Progress from 0 to 1, shown as a ring in the bottom right corner when there is no count or badge. Not shown for 0. Only shown at large size. */
    progress?: number;
    /** Icon that fades in on a dark layer over the thumbnail while the mouse is on it, such as a camera on a picture that is a button to choose another one. Touch screens have no hover: use a badge there. */
    hoverIcon?: string;
    /** Shows a spinner on a dark layer over the thumbnail, such as while saving another picture. */
    loading?: boolean;
    /** Small (14 px, in filter pills), medium (20 px, in lists of values, the default, like the group avatars in the sidebar) or large (36 px, before the title of a list row like the legacy avatars). Inside an STThumbnailStack with a size, the size of the stack applies. */
    size?: ThumbnailSize;
    /** Medium is 24 px instead of 20 px on touch screens (`pointer: coarse`), for the rows of an STMenu, which are larger there too. No effect at the other sizes. */
    largerOnTouch?: boolean;
}>();

const stack = useThumbnailStack();
const resolvedSize = computed(() => stack?.size.value ?? props.size ?? 'medium');

const failed = ref(false);
watch([() => props.src, () => props.srcset, () => props.srcDark], () => {
    failed.value = false;
});

function onError() {
    failed.value = true;
    // The url often stays the same, so without this an image that could not load offline would never appear
    window.addEventListener('online', retry, { once: true });
}

function retry() {
    failed.value = false;
}

onBeforeUnmount(() => window.removeEventListener('online', retry));

const badgeIcons = computed(() => props.badges ?? (props.badge ? [{ icon: props.badge, variant: props.badgeVariant }] : []));

/** Fallback order: image, then initials, then icon. Without any of them, nothing renders. */
const kind = computed(() => {
    if (props.src && !failed.value) {
        return 'image';
    }
    if (props.initials) {
        return 'initials';
    }
    if (props.svg || props.icon) {
        return 'icon';
    }
    return null;
});

const visibleInitials = computed(() => [...props.initials ?? ''].slice(0, resolvedSize.value === 'large' ? 3 : 2).join('').toLocaleUpperCase());

const hueAndSaturation = computed(() => props.color ? hexToHueAndSaturation(props.color) : null);
const colorStyle = computed(() => hueAndSaturation.value
    ? {
            '--st-thumbnail-color': props.color!.trim(),
            '--st-thumbnail-hue': hueAndSaturation.value.hue + 'deg',
            '--st-thumbnail-saturation-factor': String(hueAndSaturation.value.saturation),
        }
    : undefined);

/** Hue in degrees and saturation from 0 to 1 of a #rgb or #rrggbb color, or null for another value. */
function hexToHueAndSaturation(hex: string): { hue: number; saturation: number } | null {
    let digits = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())?.[1];
    if (!digits) {
        return null;
    }
    if (digits.length === 3) {
        digits = [...digits].map(digit => digit + digit).join('');
    }
    const [r, g, b] = [0, 2, 4].map(index => parseInt(digits.slice(index, index + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    if (delta === 0) {
        return { hue: 0, saturation: 0 };
    }
    const lightness = (max + min) / 2;
    const saturation = delta / (1 - Math.abs(2 * lightness - 1));
    let hue: number;
    if (max === r) {
        hue = ((g - b) / delta) % 6;
    } else if (max === g) {
        hue = (b - r) / delta + 2;
    } else {
        hue = (r - g) / delta + 4;
    }
    return { hue: Math.round((hue * 60 + 360) % 360), saturation: Math.round(saturation * 100) / 100 };
}
</script>

<style lang="scss" scoped>
@use 'sass:color';
@use '@stamhoofd/scss/base/variables' as *;

// The tone of the primary light and dark colors in the hue of the color prop, like the v-color directive of the legacy avatars.
// In dark mode the lightness is inverted, like changeHueInvert in @stamhoofd/scss. The square ($raised) is lighter on a raised surface.
@function tone($original, $raised: 0%) {
    $lightness: color.lightness($original);
    @return hsl(
        var(--st-thumbnail-hue),
        calc(var(--color-saturation-factor, 1) * var(--st-thumbnail-saturation-factor) * #{color.saturation($original)}),
        calc(#{$lightness} + var(--is-dark-mode, 0) * (108% - 2 * #{$lightness} + #{$raised}))
    );
}

.st-thumbnail {
    --st-thumbnail-size: 20px;
    --st-thumbnail-background: #{$color-primary-light};
    --st-thumbnail-foreground: #{$color-primary-dark};

    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: var(--st-thumbnail-size);
    height: var(--st-thumbnail-size);
    border-radius: 5px;
    vertical-align: middle;
    user-select: none;

    &[data-size='small'] {
        --st-thumbnail-size: 14px;
        border-radius: 3px;
    }

    // Follows the legacy --block-width (36 px in lists, smaller on narrow phones and in menus), so a legacy avatar can be
    // replaced without changing its size
    &[data-size='large'] {
        --st-thumbnail-size: var(--block-width, 36px);
        // A block like the legacy avatars: in a title, a line of text can be higher than the thumbnail
        display: flex;
        border-radius: calc(var(--st-thumbnail-size) / 4);

        &[data-radius='fixed'] {
            border-radius: $border-radius;
        }
    }

    &[data-colored] {
        --st-thumbnail-background: #{tone($color-primary-light-original, var(--dark-raised-lightness, 0%))};
        --st-thumbnail-foreground: #{tone($color-primary-dark-original)};
    }

    // An icon gets the color itself, with the contrast correction of our own colors, so the color is easy to recognize
    &[data-colored][data-kind='icon']:is(:not([data-variant]), [data-variant='primary'], [data-variant='transparent']) {
        @include color-on-background(var(--st-thumbnail-color), --st-thumbnail-foreground);
    }

    &[data-variant='secondary'] {
        --st-thumbnail-background: #{$color-secundary-background};
        --st-thumbnail-foreground: #{$color-secundary-dark};
    }

    &[data-variant='tertiary'] {
        --st-thumbnail-background: #{$color-tertiary-background};
        --st-thumbnail-foreground: #{$color-tertiary-dark};
    }

    &[data-variant='success'] {
        --st-thumbnail-background: #{$color-success-background};
        --st-thumbnail-foreground: #{$color-success-dark};
    }

    &[data-variant='warning'] {
        --st-thumbnail-background: #{$color-warning-background};
        --st-thumbnail-foreground: #{$color-warning-dark};
    }

    &[data-variant='error'] {
        --st-thumbnail-background: #{$color-error-background};
        --st-thumbnail-foreground: #{$color-error-dark};
    }

    &[data-variant='gray'] {
        --st-thumbnail-background: #{$color-background-shade-darker};
        --st-thumbnail-foreground: #{$color-dark};
    }

    &[data-variant='transparent'] {
        --st-thumbnail-background: transparent;
    }

    // Same as the white class of the legacy style-image-with-icon
    &[data-variant='white'] {
        --st-thumbnail-background: #{$color-background};
        --st-thumbnail-foreground: #{$color-dark};
        --st-thumbnail-shadow:
            inset 1px 1px 0.5px 0px rgba(255, 255, 255, calc(1 - var(--is-dark-mode, 0) * 0.9)),
            inset -1px -1px 0.5px 0px rgba(255, 255, 255, calc(1 - var(--is-dark-mode, 0) * 0.9)),
            inset -5px -5px 20px 0px rgba(0, 0, 0, calc(0.01 - var(--is-dark-mode, 0) * 0.01)),
            0 0px 0px 1px rgba(0, 0, 0, 0.03),
            0 0px 10px 0 rgba(0, 0, 0, 0.03),
            0px 10px 20px 5px rgba(0, 0, 0, 0.03);
    }

    // An image that fills the square has no color of its own: without a variant its badge is dark gray, like the legacy avatars with a photo
    &[data-kind='image']:not([data-fit='contain'], [data-variant]) {
        --st-thumbnail-foreground: #{$color-dark};
    }

    > .picture {
        display: contents;
        border-radius: inherit;
    }

    > .picture > .image {
        display: block;
        // Also inside a legacy illustration-list, which adds a margin to every image
        margin: 0;
        width: 100%;
        height: 100%;
        border-radius: inherit;
        object-fit: cover;
    }

    &[data-kind='initials'],
    &[data-kind='icon']:is([data-size='large'], [data-filled]),
    &[data-kind='image'][data-fit='contain'],
    &[data-kind='image'][data-fit='full'][data-variant]:not([data-variant='white']) {
        background: var(--st-thumbnail-background);
        color: var(--st-thumbnail-foreground);
        box-shadow: var(--st-thumbnail-shadow, none);
    }

    // The shadow of the white variant also goes around a photo
    &[data-kind='image'] {
        box-shadow: var(--st-thumbnail-shadow, none);
    }

    &[data-fit='full'] > .picture > .image {
        object-fit: contain;
    }

    &[data-fit='contain'] > .picture > .image {
        width: calc(var(--st-thumbnail-size) * 2 / 3);
        height: calc(var(--st-thumbnail-size) * 2 / 3);
        border-radius: 0;
        object-fit: contain;
    }

    // A smaller logo is hard to recognize
    &[data-fit='contain'][data-size='medium'] > .picture > .image {
        width: calc(var(--st-thumbnail-size) * 0.8);
        height: calc(var(--st-thumbnail-size) * 0.8);
    }

    // 24 px like the logos in the legacy avatars, also when --block-width makes the square smaller, but never larger than the square
    &[data-fit='contain'][data-size='large'] > .picture > .image {
        width: min(24px, var(--st-thumbnail-size));
        height: min(24px, var(--st-thumbnail-size));
    }

    > .initials {
        &::before {
            content: attr(data-initials);
        }

        font-size: 10px;
        font-weight: $font-weight-bold;
        line-height: 1;
    }

    &[data-size='small'] > .initials {
        font-size: 9px;
    }

    // Two letters fit in the square with a small margin, like the group avatars in the sidebar. Not at large size, which
    // keeps the font of the legacy avatars.
    &:not([data-size='large']) > .initials[data-length='2'] {
        font-size: 8px;
    }

    &[data-size='small'] > .initials[data-length='2'] {
        font-size: 7px;
        letter-spacing: -0.2px;
    }

    // About 1.2 times as large, except an icon without background, which stays as large as the other icons in a menu
    &[data-size='medium'][data-larger-on-touch] {
        @media (pointer: coarse) {
            --st-thumbnail-size: 24px;
            border-radius: 6px;

            > .initials {
                font-size: 12px;

                &[data-length='2'] {
                    font-size: 10px;
                }
            }
        }
    }

    // After every other radius
    &[data-size][data-radius='circle'] {
        border-radius: 50%;
    }

    &[data-size='large'] > .initials {
        font-size: min(calc(var(--st-thumbnail-size) * 0.4), 14px);
        // Centered in a line of the full height, like the legacy avatars, so the letters land on the same pixels at an odd size
        line-height: var(--st-thumbnail-size);

        &[data-length='1'] {
            font-size: min(calc(var(--st-thumbnail-size) * 0.5), 14px);
        }

        &[data-length='3'] {
            font-size: calc(var(--st-thumbnail-size) * 0.32);
            letter-spacing: -0.5px;
        }
    }

    // Same font sizes as an organization with three letters, and slightly larger for one letter
    &[data-size='large'][data-initials-size='small'] > .initials {
        &[data-length='1'] {
            font-size: calc(var(--st-thumbnail-size) * 0.4);
        }

        &[data-length='2'] {
            font-size: calc(var(--st-thumbnail-size) * 0.32);
        }
    }

    // A large icon has the color of the thumbnail, or its own color, such as the Stripe icon
    &:not([data-size='large']) > .fallback-icon {
        color: $color-gray-1;
    }

    &[data-colored]:not([data-size='large']) > .fallback-icon {
        color: var(--st-thumbnail-foreground);
    }

    &[data-size='small'] > .fallback-icon {
        --st-icon-size: 14px;
    }

    &[data-variant='gray']:not([data-size='large']) > .fallback-icon {
        color: var(--st-thumbnail-foreground);
    }

    &[data-filled]:not([data-size='large']) > .fallback-icon {
        --st-icon-size: 14px;
        color: var(--st-thumbnail-foreground);
        font-size: var(--st-icon-size);
    }

    &[data-filled][data-size='small'] > .fallback-icon {
        --st-icon-size: 10px;
    }

    // The sizes and the visual correction (1.5 px to the right) of the icons in the legacy avatars
    &[data-size='large'] > .fallback-icon {
        --st-icon-size: 20px;
        margin-right: -3px;

        @media (max-width: 350px) {
            --st-icon-size: 14px;
        }
    }

    &[data-size='large'][data-icon-size='large'] > .fallback-icon {
        --st-icon-size: 24px;

        @media (max-width: 400px) {
            --st-icon-size: 20px;
        }

        @media (max-width: 350px) {
            --st-icon-size: 14px;
        }
    }

    // The size of an STIcon, but without the visual correction of the icon font. As specific as that correction.
    &[data-size] > .own-icon {
        display: flex;
        width: var(--st-icon-size, 16px);
        height: var(--st-icon-size, 16px);
        margin-right: 0;
    }

    // The same in both themes, like the photo below it
    > .overlay {
        --st-spinner-color: currentColor;

        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: inherit;
        background: rgba(0, 0, 0, 0.5);
        color: white;
        opacity: 0;
        transition: opacity 0.2s;

        > .icon {
            transform: scale(0.7);
            transition: transform 0.2s;

            @media (prefers-reduced-motion: reduce) {
                transform: none;
            }
        }
    }

    // The letters or icon make room for the icon or spinner of the overlay
    @mixin show-overlay {
        > .overlay {
            opacity: 1;

            > .icon {
                transform: none;
            }
        }

        > .initials,
        > .fallback-icon {
            opacity: 0;
        }
    }

    &[data-hover-icon] > .initials,
    &[data-hover-icon] > .fallback-icon {
        transition: opacity 0.2s;
    }

    &[data-loading] {
        @include show-overlay;
    }

    @media (hover: hover) {
        &[data-hover-icon]:hover {
            @include show-overlay;
        }
    }

    > .badge,
    > .count,
    > .progress {
        position: absolute;
        right: 0;
        bottom: 0;
        transform-origin: bottom right;
        transform: scale(var(--st-thumbnail-badge-scale, var(--block-aside-scale, 1))) translate(50%, 50%);

        // Smaller with a smaller --block-width, like the aside of the legacy avatars. Firefox has no typed arithmetic (px / px)
        // and uses the scale that a view with a smaller --block-width sets for the legacy avatars.
        @supports (transform: scale(calc(10px / 15px))) {
            --st-thumbnail-badge-scale: min(1, calc(var(--st-thumbnail-size) / 36px));
        }
    }

    // The corner of the square lies outside a circle: center them on the edge of the circle
    &[data-radius='circle'] > :is(.badge, .count, .progress) {
        right: 14.6%;
        bottom: 14.6%;
    }

    // Block layout like the aside of the legacy avatars: several icons stack from top to bottom, and each glyph sits on
    // the same baseline as in legacy, which can differ by a pixel from a centered flex layout
    > .badge {
        display: block;
        line-height: 1;
        color: var(--st-thumbnail-foreground);

        > .icon {
            display: block;
        }

        &[data-size='medium']:not([data-outlined]) {
            border-radius: 40px;
            background: $color-background;
        }

        // Same as the legacy gray icon class
        > [data-badge-color='gray'] {
            color: $color-gray-4;
        }
    }

    // A circle in the background color behind the count or the progress, like the aside of the legacy avatars
    > .count,
    > .progress {
        display: flex;
        background: $color-background;
        border-radius: 40px;
    }

    > .count {
        padding: 2px;
    }

    // In a stack, a fallback icon stands apart, and a square (image, initials or filled icon) partly covers the square before it,
    // with a ring in the background color
    &[data-stacked] + &[data-stacked] {
        margin-left: 2px;
    }

    &[data-stacked]:is(:not([data-kind='icon']), [data-filled]) + &[data-stacked]:is(:not([data-kind='icon']), [data-filled]) {
        margin-left: -1px;
        // What is behind the stack can set its own color, such as a selected row
        box-shadow: 0 0 0 1.5px var(--st-thumbnail-ring, #{$color-background});
    }
}
</style>
