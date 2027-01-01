<template>
    <button
        type="button"
        class="st-check-tile"
        role="checkbox"
        :aria-checked="model"
        :aria-busy="loading ? true : undefined"
        :aria-describedby="status ? statusId : undefined"
        :title="error && !loading ? error : undefined"
        :data-error="error ? '' : undefined"
        @click="model = !model"
    >
        <span class="photo">
            <span class="picture">
                <slot />
            </span>
            <span v-if="loading" class="badge">
                <STSpinner />
            </span>
            <span v-else-if="error" class="badge">
                <STStatusIcon icon="error" variant="warning" />
            </span>
            <span v-else-if="model" class="badge">
                <STStatusIcon icon="success" variant="success" />
            </span>
        </span>
        <span class="title">{{ title }}</span>
        <span v-if="description" class="description">{{ description }}</span>
        <!-- Hidden, so it is only the description of the checkbox and not a part of its name -->
        <span v-if="status" :id="statusId" hidden>{{ status }}</span>
    </button>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import STSpinner from '../feedback/STSpinner.vue';
import STStatusIcon from '../typography/STStatusIcon.vue';

/** Whether the person or item is checked. */
const model = defineModel<boolean>({ default: false });

const props = defineProps<{
    /** Translated text below the photo, such as a first name. At most two lines. */
    title: string;
    /** Smaller gray text below the title, such as a last name. At most two lines. */
    description?: string;
    /** Shows a spinner instead of the check while the change is being saved. The tile can still be pressed. */
    loading?: boolean;
    /** Translated text for screen readers while loading. */
    loadingLabel?: string;
    /** Translated reason why the change is not saved yet. Shows a yellow ring and icon instead of the green ones, with this text as tooltip and for screen readers. */
    error?: string | null;
}>();

defineSlots<{
    /** An STThumbnail with `size="large"` and `radius="circle"`. The tile makes it 64 px wide, and gray until it is checked: do not change its color with the state. */
    default?(): any;
}>();

const statusId = useId();
const status = computed(() => props.loading ? props.loadingLabel : props.error);
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;
@use '../typography/status-colors.scss' as *;

.st-check-tile {
    --tile-ring: #{$color-success};

    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
    box-sizing: border-box;
    // The ring is 6 px wider than the photo on each side
    min-width: 80px;
    width: 100%;
    margin: 0;
    padding: 8px 2px;
    border: 0;
    border-radius: 12px;
    background: transparent;
    color: $color-dark;
    font: inherit;
    line-height: 1.25;
    text-align: center;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
    // A long press can open a menu, instead of the one of the browser for the photo
    -webkit-touch-callout: none;
    user-select: none;

    &[data-error] {
        --tile-ring: #{$color-status-warning};
    }

    &:focus-visible {
        @include focus-outline;
    }

    &:active {
        transform: scale(0.96);
    }
}

.photo {
    // The size of a large STThumbnail
    --block-width: 64px;

    position: relative;
    width: var(--block-width);
    height: var(--block-width);
    border-radius: 50%;
    transition: box-shadow 0.15s;
}

[aria-checked='true'] > .photo {
    box-shadow: 0 0 0 3px $color-background, 0 0 0 6px var(--tile-ring);
}

// The picture gets its color when it is checked
.picture {
    display: block;
    filter: grayscale(1);
    transition: filter 0.15s, opacity 0.15s;

    // Initials stay readable
    &:has(img) {
        opacity: 0.55;
    }

    [aria-checked='true'] > .photo > & {
        filter: none;
        opacity: 1;
    }
}

.badge {
    position: absolute;
    right: -7px;
    bottom: -5px;
    display: flex;
    border-radius: 50%;
    background: $color-background;
    box-shadow: 0 0 0 2px $color-background;
}

.title,
.description {
    display: -webkit-box;
    max-width: 100%;
    overflow: hidden;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}

.title {
    margin-top: 12px;
    font-size: 14px;
    font-weight: $font-weight-semibold;
}

.description {
    color: $color-gray-text;
    font-size: 12px;
}
</style>
