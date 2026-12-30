<template>
    <hr class="style-hr st-separator" :data-smartphone-only="smartphoneOnly ? '' : undefined">
</template>

<script setup lang="ts">
withDefaults(defineProps<{
    /** Only shows the line on a phone, such as below an STCard that has no border there. */
    smartphoneOnly?: boolean;
}>(), {
    smartphoneOnly: false,
});
</script>

<style lang="scss" scoped>
.st-separator[data-smartphone-only] {
    @media (min-width: 601px) {
        display: none;
    }
}
</style>
