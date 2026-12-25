<template>
    <div class="st-view" data-testid="member-view">
        <STNavigationBar :title="member.member.details.name">
            <template #right>
                <button v-tooltip="$t('%XO')" class="button icon edit" type="button" data-testid="edit-member-button" @click="doEdit" />
            </template>
        </STNavigationBar>

        <main>
            <h1 class="style-navigation-title with-icons">
                <span v-if="showProfilePictures" class="block-icon">
                    <MemberProfilePicture :member="member" editable />
                </span>
                <span class="icon-spacer">{{ member.member.details.name }}</span>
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
                    <ViewMemberActionsBox :member="member" />
                    <ViewMemberAccountsBox :member="member" />
                </div>
            </div>
        </main>
    </div>
</template>

<script setup lang="ts">
import ViewMemberAccountsBox from '@stamhoofd/components/members/components/view/ViewMemberAccountsBox.vue';
import ViewMemberActionsBox from '@stamhoofd/components/members/components/view/ViewMemberActionsBox.vue';
import ViewMemberAdministrativeBox from '@stamhoofd/components/members/components/view/ViewMemberAdministrativeBox.vue';
import ViewMemberEmergencyContactsBox from '@stamhoofd/components/members/components/view/ViewMemberEmergencyContactsBox.vue';
import ViewMemberGeneralBox from '@stamhoofd/components/members/components/view/ViewMemberGeneralBox.vue';
import ViewMemberJudicialRecordBox from '@stamhoofd/components/members/components/view/ViewMemberJudicialRecordBox.vue';
import ViewMemberParentsBox from '@stamhoofd/components/members/components/view/ViewMemberParentsBox.vue';
import ViewMemberRecordCategoriesBox from '@stamhoofd/components/members/components/view/ViewMemberRecordCategoriesBox.vue';
import ViewMemberRegistrationsBox from '@stamhoofd/components/members/components/view/ViewMemberRegistrationsBox.vue';
import { useFeatureFlagComputed } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import MemberProfilePicture from '@stamhoofd/components/members/components/MemberProfilePicture.vue';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { useEditMember } from '@stamhoofd/components/members/hooks/useEditMember.ts';
import type { PlatformMember } from '@stamhoofd/structures';
import { Gender, JudicialRecordStatus } from '@stamhoofd/structures';
import { computed } from 'vue';

const props = defineProps<{
    member: PlatformMember;
}>();

const editMember = useEditMember();
const showProfilePictures = useFeatureFlagComputed(profilePictureFeatureFlag);

/** An extract the member still has to deliver is the first thing to see; any other status can wait below the rest. */
const judicialRecordAsksForAction = computed(() => {
    const status = props.member.judicialRecord.status;
    return status === JudicialRecordStatus.Required || status === JudicialRecordStatus.TemporarilyRejected;
});

async function doEdit() {
    await editMember(props.member, { title: $t('%XO') });
}

</script>
