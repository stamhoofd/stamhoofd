<template>
    <STSeparator />
    <STTitle :level="2">
        {{ $t('Tickets met dit zaalplan') }}
    </STTitle>
    <p>{{ $t('Bezoekers kiezen hun plaats op dit zaalplan als ze een van deze tickets bestellen.') }}</p>

    <STMessageBox v-if="tickets.length === 0">
        {{ $t('Deze webshop heeft nog geen tickets. Voeg ze eerst toe, daarna kan je ze hier koppelen.') }}
    </STMessageBox>

    <template v-else>
        <STList>
            <STCheckboxListItem
                v-for="ticket of tickets"
                :key="ticket.id"
                data-testid="seating-plan-ticket"
                :title="getName(ticket)"
                :description="getDescription(ticket)"
                :model-value="isLinked(ticket)"
                @update:model-value="setLinked(ticket, $event)"
            >
                <template v-if="ticket.reservedSeats.length > 0 && ticket.seatingPlanId !== getOriginalSeatingPlanId(ticket)" #footer>
                    <STMessageBox variant="warning" size="small">
                        {{ $t('Er zijn al plaatsen gereserveerd voor dit ticket. Wijzig het zaalplan enkel als dezelfde rijen en zetelnummers in het nieuwe zaalplan bestaan.') }}
                    </STMessageBox>
                </template>
            </STCheckboxListItem>
        </STList>

        <STMessageBox v-if="hasTicketsAtSameTime" variant="error">
            {{ $t('%Zs5') }}
        </STMessageBox>
    </template>
</template>

<script lang="ts" setup>
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { PrivateWebshop, Product, ProductType, WebshopTicketType } from '@stamhoofd/structures';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';

const props = defineProps<{
    seatingPlanId: string;
    /** The webshop with all changes applied */
    webshop: PrivateWebshop;
    /** The webshop without the changes */
    originalWebshop: PrivateWebshop;
}>();

const emit = defineEmits<{
    'patch:webshop': [patch: AutoEncoderPatchType<PrivateWebshop>];
}>();

const tickets = computed(() => props.webshop.products.filter(p => props.webshop.meta.ticketType === WebshopTicketType.Tickets || p.type === ProductType.Ticket || p.type === ProductType.Voucher || isLinked(p)));
const linkedTickets = computed(() => tickets.value.filter(isLinked));

// Tickets don't share their reserved seats, so the same seat would be sold twice
const hasTicketsAtSameTime = computed(() => {
    const dates = linkedTickets.value.flatMap(p => p.dateRange ? [p.dateRange.toString()] : []);
    return new Set(dates).size !== dates.length;
});

function isLinked(ticket: Product) {
    return ticket.seatingPlanId === props.seatingPlanId;
}

function getOriginalSeatingPlanId(ticket: Product) {
    return props.originalWebshop.products.find(p => p.id === ticket.id)?.seatingPlanId ?? null;
}

function getName(ticket: Product) {
    return ticket.name || $t('%CL');
}

function getDescription(ticket: Product) {
    const lines: string[] = [];
    if (ticket.dateRange) {
        lines.push(Formatter.capitalizeFirstLetter(ticket.dateRange.toString()));
    }

    const otherPlan = isLinked(ticket) ? null : props.webshop.meta.seatingPlans.find(p => p.id === ticket.seatingPlanId);
    if (otherPlan) {
        lines.push($t('Gebruikt nu zaalplan {name}', { name: otherPlan.name }));
    }
    return lines.join(' · ') || undefined;
}

function setLinked(ticket: Product, linked: boolean) {
    // Unlinking a ticket that used another seating plan restores that one
    const original = getOriginalSeatingPlanId(ticket);
    const unlinked = original === props.seatingPlanId ? null : original;

    const patch = PrivateWebshop.patch({});
    patch.products.addPatch(Product.patch({ id: ticket.id, seatingPlanId: linked ? props.seatingPlanId : unlinked }));
    emit('patch:webshop', patch);
}
</script>
