<template>
    <STListItem right-align="top" smartphone-left="inline">
        <template #left>
            <STThumbnail :src="logo" :fit="isLogoTransparent ? 'contain' : 'cover'" :variant="isLogoTransparent ? 'white' : 'primary'" icon="card" size="large" :badge="badge.icon" :badge-variant="badge.variant" role="img" :aria-label="`${provider}: ${status.text}`" />
        </template>

        <STListItemTitle :title="title" :suffix="suffix" bold>
            <template v-if="tag" #suffix>
                <STTag v-bind="tag" />
            </template>
        </STListItemTitle>
        <STSecondaryText v-if="description" :label="description" />
        <slot />

        <template #right>
            <STButton variant="icon" icon="more" :label="$t('Opties voor {name}', { name: title })" @click="emit('menu', $event)" />
        </template>

        <template v-if="$slots.footer" #footer>
            <slot name="footer" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import type { ThumbnailBadge } from '@stamhoofd/ui/typography/ThumbnailBadge';
import { computed } from 'vue';
import type { PaymentAccountStatus } from './PaymentAccountStatus';

const props = defineProps<{
    logo: string;
    /** Shows the whole logo on a white background. */
    isLogoTransparent?: boolean;
    /** Describes the logo for screen readers. */
    provider: string;
    status: PaymentAccountStatus;
    title: string;
    suffix?: string;
    /** Marks an account that works differently from the others. Replaces the suffix. */
    tag?: { label: string; icon: string };
    description?: string;
}>();

const emit = defineEmits<{
    menu: [event: MouseEvent];
}>();

defineSlots<{
    /** Details of the account, below the description. */
    default?(): any;
    /** What has to be done, and the buttons. */
    footer?(): any;
}>();

const badges: Record<PaymentAccountStatus['type'], ThumbnailBadge> = {
    success: { icon: 'success', variant: 'success' },
    pending: { icon: 'clock', variant: 'gray' },
    warning: { icon: 'warning', variant: 'warning' },
    error: { icon: 'error', variant: 'error' },
};
const badge = computed(() => badges[props.status.type]);
</script>
