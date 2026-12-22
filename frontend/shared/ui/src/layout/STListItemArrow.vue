<template>
    <STIcon class="st-list-item-arrow" name="arrow-right-small" />
</template>

<script setup lang="ts">
import STIcon from '../typography/STIcon.vue';
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-list-item-arrow {
    color: $color-gray-4;
}
</style>
