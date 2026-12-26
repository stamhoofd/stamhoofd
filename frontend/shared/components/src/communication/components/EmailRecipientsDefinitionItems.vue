<template>
    <EmailRecipientsDefinitionItem v-if="selections.length !== 1 && count !== null" data-testid="email-recipients" :label="$t('Voor')" :selection="null" :loading="false" :count="count" :selectable="canOpen" @open="emit('open')" />
    <EmailRecipientsDefinitionItem
        v-for="(selection, index) in selections"
        :key="index"
        :data-testid="selections.length === 1 ? 'email-recipients' : 'email-recipient-selection'"
        :label="selections.length > 1 ? $t('Selectie') : $t('Voor')"
        :selection="selection"
        :loading="loading"
        :count="selections.length === 1 ? count : null"
        :selectable="selections.length === 1 && canOpen"
        @open="emit('open')"
    />
</template>

<script setup lang="ts">
import type { EmailPreview } from '@stamhoofd/structures';
import { EmailStatus } from '@stamhoofd/structures';
import { computed } from 'vue';
import { useEmailRecipientSelections } from '../hooks/useEmailRecipientPills';
import EmailRecipientsDefinitionItem from './EmailRecipientsDefinitionItem.vue';

/**
 * The rows of an email that say who gets it. One row, unless recipients were selected with different filters: then the
 * total comes first, with a row for each selection below it.
 */
const props = defineProps<{
    email: EmailPreview;
}>();

const emit = defineEmits<{
    /** Open the list of recipients. */
    open: [];
}>();

const { selections, loading } = useEmailRecipientSelections(() => props.email);
const count = computed(() => props.email.sendAsEmail ? (props.email.emailRecipientsCount || null) : null);
const canOpen = computed(() => count.value !== null && props.email.status !== EmailStatus.Draft);
</script>
