<template>
    <ProfilePictureButton v-if="editable" v-slot="{ hoverIcon, loading }" :image="member.patchedMember.details.profilePicture" :save="save">
        <!-- A touch screen has no hover to show that the picture is a button -->
        <MemberThumbnail :member="member" :hover-icon="hoverIcon" :loading="loading" :badge="isTouch ? { icon: hoverIcon } : null" />
    </ProfilePictureButton>
    <MemberThumbnail v-else :member="member" />
</template>

<script setup lang="ts">
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import type { Image, PlatformMember } from '@stamhoofd/structures';
import { MemberDetails, MemberWithRegistrationsBlob } from '@stamhoofd/structures';
import { useCoarsePointer } from '@stamhoofd/ui/hooks/useCoarsePointer.ts';
import ProfilePictureButton from '../../images/ProfilePictureButton.vue';
import MemberThumbnail from '../../thumbnails/MemberThumbnail.vue';
import { usePlatformFamilyManager } from '../PlatformFamilyManager';

/** The profile picture of a member next to their name. Choosing another one saves it immediately. */
const props = defineProps<{
    member: PlatformMember;
    editable: boolean;
}>();

const platformFamilyManager = usePlatformFamilyManager();
const isTouch = useCoarsePointer();

async function save(profilePicture: Image | null) {
    const patch: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob> = new PatchableArray();
    patch.addPatch(MemberWithRegistrationsBlob.patch({
        id: props.member.id,
        details: MemberDetails.patch({ profilePicture }),
    }));
    await platformFamilyManager.isolatedPatch([props.member], patch);
}
</script>
