<template>
    <STThumbnail size="large" :icon="look.icon" :icon-size="iconSize" :color="look.color" />
</template>

<script setup lang="ts">
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import { getEventTypeLook } from './eventTypeLook';

const props = withDefaults(defineProps<{
    type: { icon: string | null; color: string | null };
    iconSize?: 'medium' | 'large';
}>(), {
    iconSize: 'medium',
});

const look = computed(() => getEventTypeLook(props.type));
</script>
