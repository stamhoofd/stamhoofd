<template>
    <div class="hover-box container">
        <hr>
        <h2 class="style-with-button">
            <div>{{ ParentTypeHelper.getName(parent.type) }}</div>
        </h2>

        <STDefinitionList>
            <STDefinitionListItem :label="$t('%1Os')" :value="parent.name" copyable />
            <STDefinitionListItem :label="$t('%2k')" :value="parent.phone" copyable />
            <STDefinitionListItem v-if="emails.length" :label="$t('%1FK')">
                <EmailAddresses :emails="emails" />
            </STDefinitionListItem>
            <STDefinitionListItem v-if="parent.address" :label="$t('%Cn')" :value="formatAddress(parent.address)" copyable />
            <STDefinitionListItem v-if="parent.nationalRegisterNumber !== NationalRegisterNumberOptOut" :label="$t('%wK')" :value="parent.nationalRegisterNumber" copyable />
        </STDefinitionList>
    </div>
</template>

<script setup lang="ts">
import EmailAddresses from '#email/EmailAddresses.vue';
import { useFormatAddress } from '#hooks/useFormatAddress.ts';
import type { Parent, PlatformMember } from '@stamhoofd/structures';
import { NationalRegisterNumberOptOut, ParentTypeHelper } from '@stamhoofd/structures';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import { computed } from 'vue';

defineOptions({
    inheritAttrs: false,
});

const props = defineProps<{
    parent: Parent;
    member: PlatformMember;
}>();

const formatAddress = useFormatAddress();
const emails = computed(() => [props.parent.email, ...props.parent.alternativeEmails].filter(email => !!email) as string[]);
</script>
