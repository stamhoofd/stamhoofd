<template>
    <STFilterPillBar readonly data-testid="email-recipient-pills">
        <EmailRecipientPillSections v-for="(subfilter, index) in recipientFilter.filters" :key="index + subfilter.type" :subfilter="subfilter" :organization-id="organizationId" :names="names" />
    </STFilterPillBar>
</template>

<script setup lang="ts">
import type { EmailRecipientFilter } from '@stamhoofd/structures';
import STFilterPillBar from '@stamhoofd/ui/inputs/STFilterPillBar.vue';
import { useRecipientFilterNames } from '../hooks/useEmailRecipientPills';
import EmailRecipientPillSections from './EmailRecipientPillSections.vue';

/**
 * Who an email goes to, as read-only pills: per kind of recipient the search query and the filter it was selected with.
 */
defineProps<{
    recipientFilter: EmailRecipientFilter;
    /** The organization the email belongs to. */
    organizationId: string | null;
}>();

const names = useRecipientFilterNames();
</script>
