<template>
    <div v-color="email.organization?.meta.color" class="st-view">
        <STNavigationBar :title="title" />

        <main>
            <p class="style-title-prefix flex">
                {{ !organization && email.organization && email.fromName && (email.organization.name !== email.fromName) ? `${email.organization.name} (${email.fromName || email.organization?.name || email.fromAddress })` : email.fromName || email.organization?.name || email.fromAddress }}
            </p>
            <h1>{{ title }}</h1>

            <ScrollableSegmentedControl v-if="email.recipients.length > 1" v-model="selectedRecipient" :items="props.email.recipients" :labels="props.email.recipients.map(r => r.member?.firstName ?? (r.id))" />
            <EmailPreviewBox :email="email" :recipient="selectedRecipient" :allow-clicks="true" :web-version="true" />

            <hr>
            <STDefinitionList>
                <STDefinitionListItem v-if="email.sentAt && email.status === EmailStatus.Sent" :label="$t('%1F5')" :value="formatDateTime(email.sentAt)" />
                <STDefinitionListItem :label="$t('%1Fd')" :value="email.fromAddress" copyable />
            </STDefinitionList>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { useOrganization } from '@stamhoofd/components/hooks/useOrganization';
import EmailPreviewBox from '@stamhoofd/components/communication/components/EmailPreviewBox.vue';
import ScrollableSegmentedControl from '@stamhoofd/components/inputs/ScrollableSegmentedControl.vue';
import type { EmailWithRecipients } from '@stamhoofd/structures';
import { EmailStatus } from '@stamhoofd/structures';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import { computed, ref } from 'vue';

const props = defineProps<{
    email: EmailWithRecipients;
}>();
const organization = useOrganization();

const title = computed(() => {
    return props.email.replacedSubject || $t('%1D1');
});

const selectedRecipientId = ref<string | null>(null);
const selectedRecipient = computed({
    get: () => {
        if (!selectedRecipientId.value) {
            return props.email.recipients[0] ?? null;
        }
        return props.email.recipients.find(r => r.id === selectedRecipientId.value) ?? props.email.recipients[0] ?? null;
    },
    set: (val) => {
        selectedRecipientId.value = val?.id ?? null;
    },
});

</script>
