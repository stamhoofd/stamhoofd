<template>
    <div class="hover-box container">
        <hr>
        <STDefinitionList :aria-label="$t('%YI')">
            <STDefinitionListItem icon="user" :label="$t('%1Os')" :value="details.name" copyable />
            <STDefinitionListItem v-if="hasNickname && details.nickname" icon="label" :label="$t('Bijnaam')" :value="details.nickname" copyable />
            <STDefinitionListItem icon="smartphone" :label="$t('%2k')" :value="details.phone" copyable />
            <STDefinitionListItem v-if="emails.length" icon="email" :label="$t('%1FK')">
                <EmailAddresses :emails="emails" />
            </STDefinitionListItem>
            <STDefinitionListItem v-if="details.address" icon="location" :label="$t('%Cn')" :value="formatAddress(details.address)" copyable />
            <STDefinitionListItem v-if="details.birthDay" icon="calendar" :label="$t('%17w')" :value="details.birthDayFormatted" :description="details.age === null ? null : $t('%aR2', {age: details.age.toString()})" />
            <STDefinitionListItem v-if="hasNickname && details.showInAttendances" icon="check-list-filled" :label="$t('Bij activiteiten')" :value="visibility" />
        </STDefinitionList>
    </div>
</template>

<script setup lang="ts">
import EmailAddresses from '#email/EmailAddresses.vue';
import { useFormatAddress } from '#hooks/useFormatAddress.ts';
import { useHasNickname } from '#members/hooks/useHasNickname.ts';
import type { PlatformMember } from '@stamhoofd/structures';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import { computed } from 'vue';

defineOptions({
    inheritAttrs: false,
});

const props = defineProps<{
    member: PlatformMember;
}>();

const hasNickname = useHasNickname(() => props.member);
const formatAddress = useFormatAddress();
const details = computed(() => props.member.patchedMember.details);
const visibility = computed(() => {
    if (!details.value.showInAttendances?.value) {
        return $t('Anoniem voor andere leden');
    }
    return details.value.profilePicture && !details.value.pictureConsent
        ? $t('Zichtbaar voor andere leden, zonder profielfoto')
        : $t('Zichtbaar voor andere leden');
});
const emails = computed(() => [details.value.email, ...details.value.alternativeEmails].filter(email => !!email) as string[]);
</script>
