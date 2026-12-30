<template>
    <STThumbnail
        :src="photo?.getPathForSize(36, 36)"
        :fit="showProfilePictures ? 'cover' : 'full'"
        :radius="showProfilePictures ? 'circle' : (photo ? 'fixed' : 'scaled')"
        :initials="initials"
        :color="ColorHelper.getColorForId(member.id)"
        icon="user"
        :badge="badge?.icon"
        :badge-variant="badge?.variant ?? 'gray'"
        :badge-size="badge?.size ?? (photo && !showProfilePictures ? 'medium' : 'small')"
        :hover-icon="hoverIcon"
        :loading="loading"
        size="large"
    />
</template>

<script setup lang="ts">
import type { PlatformMember } from '@stamhoofd/structures';
import { GroupType } from '@stamhoofd/structures';
import type { ThumbnailBadge } from '@stamhoofd/ui/typography/ThumbnailBadge.ts';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import { ColorHelper } from '../ColorHelper.ts';
import { useContext } from '../hooks/useContext.ts';
import { useFeatureFlag } from '../hooks/useFeatureFlag.ts';
import { getGroupIconImage } from './groupSquarePhoto.ts';

const props = defineProps<{
    member: PlatformMember;
    /** Status of the member or their registration. Gray without a variant. */
    badge?: (ThumbnailBadge & { size?: 'small' | 'medium' }) | null;
    /** See STThumbnail */
    hoverIcon?: string;
    loading?: boolean;
}>();

const context = useContext();
const getFeatureFlag = useFeatureFlag();
const showProfilePictures = computed(() => !!context.value && getFeatureFlag(profilePictureFeatureFlag));
const initials = computed(() => {
    const { details } = props.member.patchedMember;
    if (!showProfilePictures.value) {
        return details.getShortCode(2);
    }
    return Formatter.firstLetters(details.firstName, 1) + Formatter.firstLetters(details.lastName, 1);
});
const groups = computed(() => props.member.filterGroups({ currentPeriod: true, types: [GroupType.Membership], includePending: false }));
/** With profile pictures: the one of the member, never of a group. Without: the photo of the group of the member, if there is only one. */
const photo = computed(() => showProfilePictures.value
    ? props.member.patchedMember.details.profilePicture
    : groups.value.length === 1 ? getGroupIconImage(groups.value[0], props.member.platform) : null);
</script>
