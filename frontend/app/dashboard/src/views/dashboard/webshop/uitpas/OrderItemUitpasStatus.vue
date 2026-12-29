<template>
    <STSecondaryText v-for="line of lines" :key="line.id" :label="line.label" :icon="line.icon" :variant="line.variant" data-testid="order-item-uitpas-status" />
</template>

<script lang="ts" setup>
import type { CartItem } from '@stamhoofd/structures';
import type { UitpasRegistration } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { UitpasRegistrationStatus } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import { DataValidator } from '@stamhoofd/utility';
import { computed } from 'vue';

/**
 * Whether UiTPAS knows about the numbers of an item in an order
 */
const props = defineProps<{
    cartItem: CartItem;
    /** Of the whole order */
    registrations: UitpasRegistration[];
}>();

const lines = computed(() => props.cartItem.uitpasNumbers.flatMap(({ uitpasNumber }) => {
    return props.registrations
        .filter(r => r.uitpasNumber === uitpasNumber && r.productId === props.cartItem.product.id)
        .map((registration) => {
            const { label, ...style } = getStatus(registration.status);
            return {
                id: registration.id,
                // The description of the item already shows a single number
                label: props.cartItem.uitpasNumbers.length > 1 ? DataValidator.formatUitpasNumber(uitpasNumber) + ': ' + label : label,
                ...style,
            };
        });
}));

function getStatus(status: UitpasRegistrationStatus): { label: string; icon: string; variant?: 'warning' | 'success' } {
    switch (status) {
        case UitpasRegistrationStatus.Registered:
            return { label: $t('Geregistreerd bij UiTPAS'), icon: 'success', variant: 'success' };
        case UitpasRegistrationStatus.RegistrationFailed:
            return { label: $t('Registreren bij UiTPAS mislukt'), icon: 'warning', variant: 'warning' };
        case UitpasRegistrationStatus.CancellationFailed:
            return { label: $t('Annuleren bij UiTPAS mislukt'), icon: 'warning', variant: 'warning' };
        case UitpasRegistrationStatus.NotLinked:
            return { label: $t('Niet geregistreerd bij UiTPAS, want er was geen UiTPAS-evenement gekoppeld'), icon: 'info-circle' };
        case UitpasRegistrationStatus.NotRegistered:
            return { label: $t('Nog niet geregistreerd bij UiTPAS'), icon: 'info-circle' };
    }
}
</script>
