<template>
    <STFilterPillBarSection data-testid="email-recipient-section">
        <STSecondaryText :label="recipient.title" />
        <UIFilterPill v-for="(pill, index) in recipient.pills" :key="index" :pill="pill" size="small" readonly />
    </STFilterPillBarSection>
    <STFilterPillBarSection v-if="recipient.contactPills.length" data-testid="email-recipient-contacts">
        <STSecondaryText :label="contactsLabel" />
        <UIFilterPill v-for="(pill, index) in recipient.contactPills" :key="index" :pill="pill" size="small" readonly />
    </STFilterPillBarSection>
</template>

<script setup lang="ts">
import type { EmailRecipientSubfilter } from '@stamhoofd/structures';
import STFilterPillBarSection from '@stamhoofd/ui/inputs/STFilterPillBarSection.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import UIFilterPill from '../../filters/components/UIFilterPill.vue';
import type { RecipientFilterNames } from '../emailRecipientConditions';
import { useEmailRecipientPills } from '../hooks/useEmailRecipientPills';

/**
 * The sections of one stored recipient filter in the read-only pill bar of EmailRecipientPills: the kind of recipient
 * with the search query and the filter, and the contacts that get the email in each organization.
 */
const props = defineProps<{
    subfilter: EmailRecipientSubfilter;
    /** The organization the email belongs to. */
    organizationId: string | null;
    names: RecipientFilterNames;
}>();

const $t = useTranslate();
const contactsLabel = $t('Naar');
const recipient = useEmailRecipientPills(() => props.subfilter, () => props.organizationId, props.names);
</script>
