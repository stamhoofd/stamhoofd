<template>
    <span class="thumbnail"><STThumbnail size="medium" filled :icon="icon" :src="picture?.getPathForSize(24, 24)" :fit="picture ? 'cover' : undefined" :radius="picture ? 'circle' : undefined" /></span>{{ name }}
</template>

<script lang="ts" setup>
import type { Image } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';

/**
 * The value of a row about a person or organization in a STDefinitionList
 */
defineProps<{
    name: string;
    /** Shown without a picture */
    icon: string;
    /** Profile picture of a member or account */
    picture?: Image | null;
}>();
</script>

<style lang="scss" scoped>
.thumbnail {
    display: inline-flex;
    // Centered on the first line of the name, without making it higher
    margin: -4px 8px -4px 0;
    vertical-align: middle;
}
</style>
