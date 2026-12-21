<template>
    <STThumbnail v-if="src || option.initials" :src="src ?? undefined" :initials="option.initials?.letters" :color="option.initials?.color" :icon="option.icon" :size="size" />
    <STIcon v-else-if="option.icon" :name="option.icon" :variant="option.color" size="small" />
</template>

<script setup lang="ts">
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import type { FilterOptionVisual } from '../FilterOptionVisual';

const props = defineProps<{
    /** Shows the image of the option, else its initials, else its icon. Shows nothing when the option has none of them. */
    option: FilterOptionVisual;
    /** Size of an image or initials: small in a filter pill, medium (the default) in a list, large on the right of a row for an image that is too small to read otherwise. Icons are always 16 px. */
    size?: 'small' | 'medium' | 'large';
}>();

const imageSize = computed(() => props.size === 'large' ? 36 : (props.size === 'small' ? 14 : 20));
const src = computed(() => props.option.src ?? props.option.image?.getPathForSize(imageSize.value, imageSize.value) ?? null);
</script>
