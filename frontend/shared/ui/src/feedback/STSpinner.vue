<template>
    <span class="spinner-container" :data-size="size">
        <span class="spinner">
            <svg width="24" height="24" :viewBox="size === 'small' ? '3 3 18 18' : '0 0 24 24'" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="12" cy="12" r="8" stroke="#0053FF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
        </span>
    </span>
</template>

<script setup lang="ts">
defineProps<{
    /** Use small (14px) next to a line of small text. */
    size?: 'small';
}>();
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

// Spans instead of divs, so the spinner can be placed inside a button
.spinner-container > span.spinner {
    display: block;
    animation: spinner-spin 2s linear infinite;
    width: 24px;
    height: 24px;
    overflow: hidden;

    > svg {
        width: 24px;
        height: 24px;
        display: block;
        animation: spinner-spin 2s infinite;
        overflow: hidden;

        > circle {
            @include color-on-background($color-primary, --spinner-color);
            // A parent can set --st-spinner-color, e.g. to currentColor on a colored background
            stroke: var(--st-spinner-color, var(--spinner-color));
            animation: spinner-circle 4s infinite;
        }
    }
}

.spinner-container {
    display: block;
    width: 24px;
    height: 24px;

    &[data-size='small'] {
        &, > span.spinner, > span.spinner > svg {
            width: 14px;
            height: 14px;
        }
    }

    &.inline {
        display: inline-block;
        vertical-align: middle;
    }

    &.center {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: auto;
    }

    &.gray {
        span.spinner > svg > circle {
            stroke: $color-gray-1;
        }
    }
}

@keyframes spinner-spin {
    0% { transform: rotate(0deg); }
    100% { transform: rotate(360deg); }
}

@keyframes spinner-circle {
    0% { stroke-dasharray: 15 100; }
    50% { stroke-dasharray: 40 100; }
    100% { stroke-dasharray: 15 100; }
}
</style>
