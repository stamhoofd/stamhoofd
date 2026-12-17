<template>
    <STThumbnail v-if="src" :src="src" />
    <STIcon v-else-if="option.icon" :name="option.icon" :variant="option.color" size="small" />
</template>

<script setup lang="ts">
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import type { FilterOptionVisual } from '../FilterOptionVisual';

const props = defineProps<{
    /** Shows the image of the option, or else its icon. Shows nothing when the option has neither. */
    option: FilterOptionVisual;
}>();

const src = computed(() => props.option.image?.getPathForSize(16, 16) ?? null);
</script>
