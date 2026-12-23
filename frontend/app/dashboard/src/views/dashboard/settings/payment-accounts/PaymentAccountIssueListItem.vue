<template>
    <STListItem left-align="center">
        <template v-if="!isPhoneWidth" #left>
            <STThumbnail v-bind="visual" variant="gray" />
        </template>
        <STListItemTitle :title="title" size="small" :level="4">
            <template v-if="isPhoneWidth" #left>
                <STThumbnail v-bind="visual" variant="gray" />
            </template>
        </STListItemTitle>
        <STSecondaryText v-if="description" :label="description" />
        <template v-if="type !== 'later'" #right>
            <STIcon v-if="type === 'refused'" name="canceled" variant="error" size="small" />
            <STIcon v-else name="warning" variant="warning" size="small" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import type { StripeAccountIssue } from '@stamhoofd/structures/StripeAccount.js';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { useIsPhoneWidth } from './useIsPhoneWidth';

defineProps<{
    title: string;
    description?: string | null;
    /** Icon or image in the thumbnail. */
    visual: { icon?: string; src?: string };
    type: StripeAccountIssue['type'];
}>();

const isPhoneWidth = useIsPhoneWidth();
</script>
