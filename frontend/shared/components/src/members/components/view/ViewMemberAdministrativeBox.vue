<template>
    <div class="container">
        <STSeparator />
        <STTitle :level="2">
            {{ $t('Administratief') }}
        </STTitle>

        <STDefinitionList>
            <STDefinitionListItem :label="$t('%19j')" :value="details.memberNumber" copyable />
            <STDefinitionListItem :label="$t('%7w')" :value="details.trackingYear?.toString()" />
            <STDefinitionListItem :label="$t('%wF')" :value="details.uitpasNumberDetails?.uitpasNumber" copyable />
            <STDefinitionListItem v-if="details.nationalRegisterNumber !== NationalRegisterNumberOptOut" :label="$t('%wK')" :value="details.nationalRegisterNumber" copyable />
            <STDefinitionListItem v-if="showLanguage" :label="$t('%14T')" :value="details.language ? LanguageHelper.getNativeName(details.language) : null" :placeholder="$t('%Zni')" />
            <STDefinitionListItem v-if="sgvSyncIsEnabled" :label="$t('%1Yp')" :value="details.lastExternalSync ? formatDate(details.lastExternalSync, true) : null" :placeholder="$t('%1Io')" :description="$t('%1Wg')" />
            <STDefinitionListItem v-if="member.member.createdAt" :label="$t('%1JJ')" :value="formatDate(member.member.createdAt, true)" />
        </STDefinitionList>
    </div>
</template>

<script setup lang="ts">
import { useSGVSync } from '#members/sgvSync.ts';
import type { PlatformMember } from '@stamhoofd/structures';
import { LanguageHelper, NationalRegisterNumberOptOut } from '@stamhoofd/structures';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed } from 'vue';
import { useShowMemberLanguage } from '../../hooks/useShowMemberLanguage';

defineOptions({
    inheritAttrs: false,
});

const props = defineProps<{
    member: PlatformMember;
}>();

const details = computed(() => props.member.patchedMember.details);
const showLanguage = useShowMemberLanguage(computed(() => props.member));
const { sgvSyncIsEnabled } = useSGVSync([props.member.member]);
</script>
