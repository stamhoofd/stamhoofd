<template>
    <STThumbnail size="large" v-bind="getPickedIconProps(look.icon)" :icon-size="iconSize" :color="look.color" />
</template>

<script setup lang="ts">
import type { CustomIcon } from '@stamhoofd/structures/files/CustomIcon.js';
import { getPickedIconProps } from '@stamhoofd/ui/inputs/PickedIcon.ts';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import { getEventTypeLook } from './eventTypeLook';

const props = withDefaults(defineProps<{
    type: { icon: CustomIcon | null; color: string | null };
    iconSize?: 'medium' | 'large';
}>(), {
    iconSize: 'medium',
});

const look = computed(() => getEventTypeLook(props.type));
</script>
