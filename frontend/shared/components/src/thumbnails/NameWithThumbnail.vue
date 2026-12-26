<template>
    <span class="thumbnail" :class="{ plain }"><STThumbnail size="medium" :filled="!plain" :variant="plain ? 'gray' : undefined" :icon="icon" :src="picture?.getPathForSize(24, 24)" :fit="picture ? 'cover' : undefined" :radius="picture ? 'circle' : undefined" /></span>{{ name }}
</template>

<script lang="ts" setup>
import type { Image } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';

/**
 * The value of a row in a STDefinitionList with an icon or picture, such as a person or organization
 */
defineProps<{
    name: string;
    /** Shown without a picture */
    icon: string;
    /** Profile picture of a member or account */
    picture?: Image | null;
    /** No background behind the icon, for something that is not a resource of its own, such as a pickup location */
    plain?: boolean;
}>();
</script>

<style lang="scss" scoped>
.thumbnail {
    display: inline-flex;
    // Centered on the first line of the name, without making it higher
    margin: -4px 8px -4px 0;
    vertical-align: middle;

    &.plain {
        // The icon is smaller than the square around it: lines up with the text below it
        margin-right: 4px;
        margin-left: -2px;
    }
}
</style>
