<template>
    <STThumbnailStack v-if="people.length">
        <AttendanceThumbnail v-for="(person, index) of people.slice(0, max)" :key="index" :person="person" size="medium" />
    </STThumbnailStack>
</template>

<script setup lang="ts">
import type { Image } from '@stamhoofd/structures';
import STThumbnailStack from '@stamhoofd/ui/typography/STThumbnailStack.vue';
import AttendanceThumbnail from './AttendanceThumbnail.vue';

/** The first people who are coming or were there. The number next to it says how many there are. */
withDefaults(defineProps<{
    people: { name: string; picture: Image | null }[];
    max?: number;
}>(), {
    max: 5,
});
</script>
