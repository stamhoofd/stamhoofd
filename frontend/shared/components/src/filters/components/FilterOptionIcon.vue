<template>
    <STThumbnail v-if="src || option.initials" :src="src ?? undefined" :initials="option.initials?.letters" :color="option.initials?.color" :icon="option.icon" :variant="option.initials ? undefined : 'gray'" :size="size" larger-on-touch />
    <!-- In a square as large as an image, so the names line up when only some options have an image, such as the payment methods with a logo. Not for a colored icon, such as a status: a list has either colored icons or images, not both -->
    <STThumbnail v-else-if="option.icon && !option.color && size === 'medium'" :icon="option.icon" variant="gray" larger-on-touch />
    <STIcon v-else-if="option.icon" :name="option.icon" :variant="option.color" size="small" />
</template>

<script setup lang="ts">
import { useCoarsePointer } from '@stamhoofd/ui/hooks/useCoarsePointer.ts';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import type { FilterOptionVisual } from '../FilterOptionVisual';

const props = withDefaults(defineProps<{
    /** Shows the image of the option, else its initials, else its icon. Shows nothing when the option has none of them. */
    option: FilterOptionVisual;
    /** Size of an image or initials: small in a filter pill, medium (the default, 24 px instead of 20 px on touch screens) in a list, large on the right of a row for an image that is too small to read otherwise. Icons are always 16 px. */
    size?: 'small' | 'medium' | 'large';
}>(), {
    size: 'medium',
});

const coarsePointer = useCoarsePointer();
const imageSize = computed(() => props.size === 'large' ? 36 : (props.size === 'small' ? 14 : (coarsePointer.value ? 24 : 20)));
const src = computed(() => props.option.src ?? props.option.image?.getPathForSize(imageSize.value, imageSize.value) ?? null);
</script>
