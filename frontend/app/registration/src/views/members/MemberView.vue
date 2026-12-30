<template>
    <div class="st-view" data-testid="member-view">
        <ViewNavigationBar :actions="actions" :title="nickname ?? member.member.details.name" />

        <main>
            <h1 class="style-navigation-title with-icons">
                <span v-if="showProfilePictures" class="block-icon">
                    <MemberProfilePicture :member="member" editable />
                </span>
                <span class="icon-spacer">{{ nickname ?? member.member.details.name }}</span>
                <STButton v-if="nickname" variant="icon" size="small" icon="edit" :label="nicknameText" data-testid="edit-nickname-button" @click="editNickname" />
                <span v-if="member.member.details.gender === Gender.Male" v-tooltip="member.member.details.defaultAge >= 18 ? $t('%XK') : $t('%XL')" class="icon male blue icon-spacer" />
                <span v-if="member.member.details.gender === Gender.Female" v-tooltip="member.member.details.defaultAge >= 18 ? $t('%XM') : $t('%XN')" class="icon female pink icon-spacer" />
            </h1>

            <div class="member-view-details split">
                <div>
                    <ViewMemberGeneralBox :member="member" />
                    <ViewMemberRegistrationsBox :member="member" />
                    <ViewMemberParentsBox :member="member" />
                    <ViewMemberEmergencyContactsBox :member="member" />
                    <ViewMemberRecordCategoriesBox :member="member" />
                    <ViewMemberAdministrativeBox :member="member" />
                    <ViewMemberJudicialRecordBox v-if="!judicialRecordAsksForAction" :member="member" />
                </div>

                <div>
                    <ViewMemberJudicialRecordBox v-if="judicialRecordAsksForAction" :member="member" />
                    <ViewMemberAccountsBox :member="member" />
                </div>
            </div>
        </main>

        <ViewActionsToolbar :actions="actions" />
    </div>
</template>

<script setup lang="ts">
import ViewMemberAccountsBox from '@stamhoofd/components/members/components/view/ViewMemberAccountsBox.vue';
import ViewMemberAdministrativeBox from '@stamhoofd/components/members/components/view/ViewMemberAdministrativeBox.vue';
import { useMemberNickname } from '@stamhoofd/components/members/hooks/useMemberNickname.ts';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import { useMemberViewActions } from '@stamhoofd/components/members/hooks/useMemberViewActions.ts';
import ViewNavigationBar from '@stamhoofd/components/navigation/ViewNavigationBar.vue';
import ViewActionsToolbar from '@stamhoofd/components/navigation/ViewActionsToolbar.vue';
import ViewMemberEmergencyContactsBox from '@stamhoofd/components/members/components/view/ViewMemberEmergencyContactsBox.vue';
import ViewMemberGeneralBox from '@stamhoofd/components/members/components/view/ViewMemberGeneralBox.vue';
import ViewMemberJudicialRecordBox from '@stamhoofd/components/members/components/view/ViewMemberJudicialRecordBox.vue';
import ViewMemberParentsBox from '@stamhoofd/components/members/components/view/ViewMemberParentsBox.vue';
import ViewMemberRecordCategoriesBox from '@stamhoofd/components/members/components/view/ViewMemberRecordCategoriesBox.vue';
import ViewMemberRegistrationsBox from '@stamhoofd/components/members/components/view/ViewMemberRegistrationsBox.vue';
import { useFeatureFlagComputed } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import MemberProfilePicture from '@stamhoofd/components/members/components/MemberProfilePicture.vue';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import type { PlatformMember } from '@stamhoofd/structures';
import { Gender, JudicialRecordStatus } from '@stamhoofd/structures';
import { computed } from 'vue';

const props = defineProps<{
    member: PlatformMember;
}>();

const actions = useMemberViewActions(props.member);
const { nickname, editText: nicknameText, edit: editNickname } = useMemberNickname(() => props.member);
const showProfilePictures = useFeatureFlagComputed(profilePictureFeatureFlag);

/** An extract the member still has to deliver is the first thing to see; any other status can wait below the rest. */
const judicialRecordAsksForAction = computed(() => {
    const status = props.member.judicialRecord.status;
    return status === JudicialRecordStatus.Required || status === JudicialRecordStatus.TemporarilyRejected;
});

</script>
