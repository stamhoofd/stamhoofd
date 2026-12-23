<template>
    <STThumbnail
        :src="photo?.getPathForSize(36, 36)"
        fit="full"
        :radius="photo ? 'fixed' : 'scaled'"
        :initials="member.patchedMember.details.getShortCode(2)"
        :color="ColorHelper.getColorForId(member.id)"
        icon="user"
        :badge="badge?.icon"
        :badge-variant="badge?.variant ?? 'gray'"
        :badge-size="photo ? 'medium' : 'small'"
        size="large"
    />
</template>

<script setup lang="ts">
import type { PlatformMember } from '@stamhoofd/structures';
import { GroupType } from '@stamhoofd/structures';
import type { ThumbnailBadge } from '@stamhoofd/ui/typography/ThumbnailBadge.ts';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import { ColorHelper } from '../ColorHelper.ts';
import { getGroupIconImage } from './groupSquarePhoto.ts';

const props = defineProps<{
    member: PlatformMember;
    /** Status of the member or their registration. Gray without a variant. */
    badge?: ThumbnailBadge | null;
}>();

const groups = computed(() => props.member.filterGroups({ currentPeriod: true, types: [GroupType.Membership], includePending: false }));
/** Photo of the group of the member, if there is only one. */
const photo = computed(() => groups.value.length === 1 ? getGroupIconImage(groups.value[0], props.member.platform) : null);
</script>
