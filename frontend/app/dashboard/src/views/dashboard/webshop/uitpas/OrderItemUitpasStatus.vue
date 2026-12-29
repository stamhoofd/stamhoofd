<template>
    <STFactLine v-for="line of lines" :key="line.id" :facts="[line]" data-testid="order-item-uitpas-status" />
</template>

<script lang="ts" setup>
import type { CartItem } from '@stamhoofd/structures';
import type { UitpasRegistration } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { UitpasRegistrationStatus } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import STFactLine from '@stamhoofd/ui/typography/STFactLine.vue';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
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
            const { value, ...style } = getStatus(registration.status);
            return {
                id: registration.id,
                // The description of the item already shows a single number
                value: props.cartItem.uitpasNumbers.length > 1 ? DataValidator.formatUitpasNumber(uitpasNumber) + ': ' + value : value,
                ...style,
            };
        });
}));

function getStatus(status: UitpasRegistrationStatus): { value: string; icon: string; iconVariant?: IconVariant } {
    switch (status) {
        case UitpasRegistrationStatus.Registered:
            return { value: $t('Geregistreerd bij UiTPAS'), icon: 'success', iconVariant: 'success' };
        case UitpasRegistrationStatus.RegistrationFailed:
            return { value: $t('Registreren bij UiTPAS mislukt'), icon: 'warning', iconVariant: 'warning' };
        case UitpasRegistrationStatus.CancellationFailed:
            return { value: $t('Annuleren bij UiTPAS mislukt'), icon: 'warning', iconVariant: 'warning' };
        case UitpasRegistrationStatus.NotLinked:
            return { value: $t('Niet geregistreerd bij UiTPAS, want er was geen UiTPAS-evenement gekoppeld'), icon: 'info-circle' };
        case UitpasRegistrationStatus.NotRegistered:
            return { value: $t('Nog niet geregistreerd bij UiTPAS'), icon: 'info-circle' };
    }
}
</script>
