<template>
    <STListItem v-long-press="editInvitation" v-color="invitationOrganization && (app !== 'dashboard' || !organization || invitationOrganization.id !== organization.id) ? invitationOrganization.meta.color : null" :selectable="isEditable" class="hover-box right-stack" @contextmenu.prevent="editInvitation($event)" @click.prevent="editInvitation($event)">
        <template #left>
            <RegistrationInvitationThumbnail v-if="group" :group="group" :organization="invitationOrganization" />
            <STThumbnail v-else :initials="Formatter.firstLetters(invitationGroupData.name, 2)" icon="group" badge="email-filled" size="large" />
        </template>
        <p v-if="invitationOrganization && (app !== 'dashboard' || !organization || invitationOrganization.id !== organization.id)" class="style-title-prefix-list">
            {{ invitationOrganization.name }}
        </p>

        <h3 class="style-title-list">
            <span>{{ $t('%1R6', {name: invitationGroupData.name}) }}</span>
        </h3>

        <p v-if="invitation.createdAt" class="style-description-small">
            {{ $t('%1UO', {date: Formatter.date(invitation.createdAt) }) }}
        </p>

        <template #right>
            <span v-if="isEditable" class="icon arrow-down-small gray" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import type { MemberRegistrationInvitation, PlatformMember } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, getCurrentInstance } from 'vue';
import { useAppContext } from '../../../context/appContext';
import { useOrganization } from '#hooks/useOrganization.ts';
import RegistrationInvitationThumbnail from '#thumbnails/RegistrationInvitationThumbnail.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';

const props = defineProps<{
    invitation: MemberRegistrationInvitation;
    member: PlatformMember;
}>();

const emit = defineEmits(['edit']);
const instance = getCurrentInstance();
const organization = useOrganization();
const app = useAppContext();
const isEditable = computed(() => {
    return !!instance?.vnode.props?.onEdit;
});

const invitationGroupData = computed(() => {
    return props.invitation.group;
});

const invitationOrganization = computed(() => {
    return props.member.organizations.find(o => o.id === props.invitation.organizationId);
});

const group = computed(() => {
    const organization = invitationOrganization.value;
    if (!organization) {
        return null;
    }

    if (organization.period.period.id === invitationGroupData.value.periodId) {
        const groupId = invitationGroupData.value.id;
        const group = organization.period.groups.find(g => g.id === groupId);
        return group;
    }

    return null;
});

function editInvitation(event: any) {
    emit('edit', event);
}
</script>
