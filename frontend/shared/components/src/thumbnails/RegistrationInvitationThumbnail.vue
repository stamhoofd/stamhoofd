<template>
    <STThumbnail
        v-if="eventPhoto"
        :src="eventPhoto.getPathForSize(36, 36)"
        radius="fixed"
        icon="calendar"
        variant="primary"
        :badge="badge.icon"
        size="large"
    />
    <RegistrationGroupThumbnail v-else :group="group" :organization="organization" :badge="badge" />
</template>

<script setup lang="ts">
import type { Event, Group, Organization } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import RegistrationGroupThumbnail from './RegistrationGroupThumbnail.vue';

const props = defineProps<{
    group: Group;
    /** Its logo is shown for a group without a photo. */
    organization?: Organization | null;
    /** Its cover photo replaces the photo of the group. */
    event?: Event;
}>();

const badge = { icon: 'email-filled' };
const eventPhoto = computed(() => props.event?.meta.coverPhoto);
</script>
