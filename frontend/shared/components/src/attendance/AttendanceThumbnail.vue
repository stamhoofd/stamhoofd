<template>
    <STThumbnail :src="person.picture?.getPathForSize(pixels, pixels)" :initials="initials" radius="circle" size="large" v-bind="$attrs" :variant="variant" />
</template>

<script setup lang="ts">
import type { Image } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';

/** The profile picture or initials of someone in an attendance list. Other attributes go to STThumbnail, such as a badge or size. */
const props = withDefaults(defineProps<{
    person: { firstName: string; lastName: string; picture: Image | null } | { name: string; picture: Image | null };
    variant?: 'gray' | 'success';
    /** Size of the image to load. */
    pixels?: number;
}>(), {
    variant: 'gray',
    pixels: 36,
});

const initials = computed(() => 'name' in props.person && !('firstName' in props.person)
    ? Formatter.firstLetters(props.person.name, 2)
    : Formatter.firstLetters((props.person as { firstName: string }).firstName, 1) + Formatter.firstLetters((props.person as { lastName: string }).lastName, 1));
</script>
