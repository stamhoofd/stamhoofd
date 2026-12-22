<template>
    <img class="st-illustration" :src="src" alt="">
</template>

<script setup lang="ts">
defineProps<{
    /** URL of the illustration, such as an import from @stamhoofd/assets/images/illustrations. Decorative: the text beside it names the row. */
    src: string;
}>();
</script>

<style lang="scss" scoped>
// The sizes of the legacy style-illustration-img
.st-illustration {
    --st-illustration-size: 32px;

    // Also inside a legacy illustration-list, which adds a margin to every image
    margin: 0;
    width: var(--st-illustration-size);
    height: var(--st-illustration-size);

    @media (max-width: 400px) {
        --st-illustration-size: 35px;
    }

    @media (max-width: 350px) {
        --st-illustration-size: 30px;
    }
}
</style>
