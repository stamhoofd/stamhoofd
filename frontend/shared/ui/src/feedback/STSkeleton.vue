<template>
    <span class="st-skeleton style-placeholder-skeleton" aria-hidden="true" />
</template>

<style scoped lang="scss">
// The parent sizes the placeholder through --st-skeleton-width and --st-skeleton-height
.st-skeleton {
    width: var(--st-skeleton-width, 50px);
    height: var(--st-skeleton-height, 1em);
    max-width: 100%;

    @media (prefers-reduced-motion: reduce) {
        animation: none;
        background-image: none;
    }
}
</style>
