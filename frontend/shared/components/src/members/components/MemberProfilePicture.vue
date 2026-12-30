<template>
    <span v-if="editable" class="member-profile-picture">
        <ProfilePictureButton v-slot="{ hoverIcon, loading }" :image="picture" :save="save">
            <!-- A touch screen has no hover to show that the picture is a button -->
            <MemberThumbnail :member="member" :hover-icon="hoverIcon" :loading="loading" :badge="isTouch && !hasPrivacy ? { icon: hoverIcon } : null" />
        </ProfilePictureButton>
        <span v-if="hasPrivacy" class="privacy">
            <STButton variant="icon" size="tiny" icon="more" :label="$t('Wie ziet deze foto?')" :touch-area="{ top: 4, left: 4 }" data-testid="picture-privacy-button" @click="showPrivacy" />
        </span>
    </span>
    <MemberThumbnail v-else :member="member" />
</template>

<script setup lang="ts">
import { useAppContext } from '#context/appContext.ts';
import { useUser } from '#hooks/useUser.ts';
import { useHasAttendance } from '#members/hooks/useHasAttendance.ts';
import { usePatchMemberDetails } from '#members/hooks/usePatchMemberDetails.ts';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { Image, PlatformMember } from '@stamhoofd/structures';
import { MemberDetails } from '@stamhoofd/structures';
import { ProfilePictureConsent } from '@stamhoofd/structures/members/ProfilePictureConsent.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import { useCoarsePointer } from '@stamhoofd/ui/hooks/useCoarsePointer.ts';
import { computed } from 'vue';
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
    await patchDetails(props.member, MemberDetails.patch({ profilePicture }));
}

async function showPrivacy(event: MouseEvent) {
    const isVisible = !!details.value.pictureConsent;
    await new ContextMenu([[
        new ContextMenuItem({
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
        }),
    ]]).show({ button: event.currentTarget as HTMLElement, yOffset: 5 });
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.member-profile-picture {
    position: relative;
    display: block;
}

.privacy {
    // The icon already has a circle
    position: absolute;
    right: -4px;
    bottom: -4px;
    display: flex;
    padding: 1px;
    border-radius: 50%;
    background: $color-current-background;
}
</style>
