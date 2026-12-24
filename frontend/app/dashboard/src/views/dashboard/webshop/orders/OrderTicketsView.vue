<template>
    <div v-if="visible" class="st-view order-tickets-view" data-testid="order-tickets-view">
        <STNavigationBar :title="$t(`%j`)" />
        <main>
            <h1 v-if="tickets.length > 1">
                {{ $t('%1t') }}
            </h1>
            <h1 v-else>
                {{ $t('%2K') }}
            </h1>

            <STList>
                <TicketRow v-for="ticket in tickets" :key="ticket.id" :ticket="ticket" :webshop-manager="webshopManager" :order="order" :open-ticket-handler="openTicketHandler" data-testid="ticket-row" @download="download([ticket])" />
            </STList>
        </main>

        <STToolbar>
            <template #right>
                <button class="button primary" type="button" @click="download(tickets)">
                    <span class="icon download" />
                    <span>{{ $t('%2E') }}</span>
                </button>
            </template>
        </STToolbar>
    </div>
</template>

<script lang="ts" setup>
import { useOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import STList from '@stamhoofd/components/layout/STList.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import STToolbar from '@stamhoofd/components/navigation/STToolbar.vue';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import { TicketPublic } from '@stamhoofd/structures';

import { computed } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import type { OpenTicketHandler } from '../tickets/TicketNavigation';
import { useTicketAccess } from '../tickets/status/useTicketAccess';
import TicketRow from './TicketRow.vue';

const props = defineProps<{
    initialOrder: PrivateOrderWithTickets;
    webshopManager: WebshopManager;
    openTicketHandler: OpenTicketHandler;
}>();

const { visible, checkAccess } = useTicketAccess(props.webshopManager);
const organization = useOrganization();
const webshop = computed(() => props.webshopManager.preview);
const order = computed(() => props.initialOrder);
const tickets = computed(() => order.value.tickets.map(t => t.getPublic(order.value)).sort(TicketPublic.sort));

async function download(selected: TicketPublic[]) {
    if (!visible.value) {
        return;
    }
    const TicketBuilder = (await import(
        /* webpackChunkName: "TicketBuilder" */
        /* webpackPrefetch: true */
        '@stamhoofd/ticket-builder',
    )).TicketBuilder;

    if (!await checkAccess()) {
        return;
    }
    const builder = new TicketBuilder(selected, webshop.value, organization.value!, order.value);
    await builder.download(checkAccess);
}
</script>
