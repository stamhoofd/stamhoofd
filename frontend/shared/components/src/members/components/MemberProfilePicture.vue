<template>
    <ProfilePictureButton v-if="editable" ref="button" v-slot="{ hoverIcon, loading }" :image="picture" :save="save" :menu="hasPrivacy" :menu-items="privacyItems">
        <!-- A touch screen has no hover to show that the picture is a button -->
        <MemberThumbnail :member="member" :hover-icon="hasPrivacy ? 'more' : hoverIcon" :loading="loading" :badge="isTouch ? { icon: hoverIcon } : null" />
    </ProfilePictureButton>
    <MemberThumbnail v-else :member="member" />
</template>

<script setup lang="ts">
import { useAppContext } from '#context/appContext.ts';
import { useUser } from '#hooks/useUser.ts';
import { useHasAttendance } from '#members/hooks/useHasAttendance.ts';
import { usePatchMemberDetails } from '#members/hooks/usePatchMemberDetails.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { ContextMenuItem } from '#overlays/ContextMenu.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { Image, PlatformMember } from '@stamhoofd/structures';
import { MemberDetails } from '@stamhoofd/structures';
import { ProfilePictureConsent } from '@stamhoofd/structures/members/ProfilePictureConsent.js';
import { useCoarsePointer } from '@stamhoofd/ui/hooks/useCoarsePointer.ts';
import { computed, useTemplateRef } from 'vue';
import ProfilePictureButton from '../../images/ProfilePictureButton.vue';
import MemberThumbnail from '../../thumbnails/MemberThumbnail.vue';

/** The profile picture of a member next to their name. Choosing another one saves it immediately. */
const props = defineProps<{
    member: PlatformMember;
    editable: boolean;
}>();

const patchDetails = usePatchMemberDetails();
const isTouch = useCoarsePointer();
const app = useAppContext();
const user = useUser();
const hasAttendance = useHasAttendance(() => props.member);
const details = computed(() => props.member.patchedMember.details);
const picture = computed(() => details.value.profilePicture);
/** Only the member and the parents can show the picture to other members. Nobody sees the picture of an anonymous member. */
const hasPrivacy = computed(() => app === 'registration' && !user.value?.impersonatedBy && hasAttendance.value
    && !!picture.value && !!details.value.showInAttendances?.value);

async function save(profilePicture: Image | null) {
    // Saved immediately, and the picture can not be restored
    if (!profilePicture && !await CenteredMessage.confirm({ title: $t('Profielfoto van {name} verwijderen?', { name: details.value.firstName }), confirmText: $t('Verwijderen') })) {
        return;
    }
    await patchDetails(props.member, MemberDetails.patch({ profilePicture }));
}

const privacyItems = computed(() => {
    if (!hasPrivacy.value) {
        return [];
    }
    const isVisible = !!details.value.pictureConsent;
    return [new ContextMenuItem({
        name: $t('Toon aan andere leden'),
        description: $t('Anders zien ze enkel de initialen.'),
        selected: isVisible,
        action: async () => {
            try {
                await patchDetails(props.member, MemberDetails.patch({
                    profilePictureConsent: ProfilePictureConsent.create({ pictureId: picture.value!.id, value: !isVisible }),
                }));
            } catch (error) {
                Toast.fromError(error).show();
            }
        },
    })];
});

const button = useTemplateRef('button');
/** The same actions for the menu of the view, because it is not clear that the picture is a button. Null when it is not. */
const viewAction = computed(() => {
    const { value } = button;
    if (!value) {
        return null;
    }
    return picture.value
        ? { name: $t('%aTJ'), icon: 'camera', childMenu: value.createMenu() }
        : { name: $t('%aHs'), icon: 'camera', action: value.chooseFile };
});
defineExpose({ viewAction });
</script>
