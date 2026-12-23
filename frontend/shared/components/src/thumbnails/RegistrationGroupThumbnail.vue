<template>
    <STThumbnail
        :src="image?.getPathForSize(36, 36)"
        :fit="photo ? 'cover' : 'full'"
        :radius="photo ? 'fixed' : 'scaled'"
        :initials="group.settings.getShortCode(2)"
        icon="group"
        :variant="variant"
        :badge="visibleBadge?.icon"
        :badge-variant="visibleBadge?.variant"
        :count="count"
        :progress="progress"
        size="large"
    />
</template>

<script setup lang="ts">
import type { Group, Organization } from '@stamhoofd/structures';
import { GroupType } from '@stamhoofd/structures';
import type { ThumbnailBadge } from '@stamhoofd/ui/typography/ThumbnailBadge.ts';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import { usePlatform } from '../hooks/usePlatform.ts';
import { getGroupIconImage } from './groupSquarePhoto.ts';

const props = withDefaults(defineProps<{
    group: Group;
    /** Its logo is shown for a group without a photo, e.g. when registrations of several organizations are listed. */
    organization?: Organization | null;
    /** Defaults to a clock for a waiting list. Null for no badge. */
    badge?: ThumbnailBadge | null;
    /** Number in the corner instead of the badge, such as the number of members with a responsibility. */
    count?: number;
    /** Progress from 0 to 1 in the corner when there is no badge or count. */
    progress?: number;
    /** Color of the letters and the square behind them. Defaults to the primary color, not to a color per group. */
    variant?: 'primary' | 'success' | 'gray';
}>(), {
    organization: null,
    badge: undefined,
    count: undefined,
    progress: undefined,
    variant: 'primary',
});

const platform = usePlatform();
const photo = computed(() => getGroupIconImage(props.group, platform.value));
const image = computed(() => photo.value ?? props.organization?.meta.squareLogo ?? null);

const visibleBadge = computed(() => props.badge === undefined && props.group.type === GroupType.WaitingList ? { icon: 'clock' } : props.badge);
</script>
