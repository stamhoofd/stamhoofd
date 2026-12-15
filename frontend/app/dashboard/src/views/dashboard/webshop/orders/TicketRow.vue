<template>
    <STListItem v-long-press="(e: MouseEvent) => openMenu(e)" class="right-stack" :selectable="true" @contextmenu.prevent="openMenu" @click="openTicket">
        <h3 class="style-title-list">
            {{ name }}
            <span v-if="ticket.getIndexText()" class="ticket-index">{{ ticket.getIndexText() }}</span>
        </h3>
        <p v-if="isSingle && order" class="style-description-small" v-text="$t('%x3')+order.number" />
        <p v-if="isSingle && order" class="style-description-small" v-text="order.data.customer.name" />
        <p v-if="!isSingle && !cartItem" class="style-description-small">
            <span class="style-tag error">{{ $t('%Vh') }}</span>
        </p>
        <p v-if="cartItem && cartItem.description" class="style-description-small pre-wrap" v-text="cartItem.description" />
        <p v-if="cartItem && cartItem.product.location" class="style-description-small" v-text="cartItem.product.location.name" />
        <p v-if="cartItem && cartItem.product.location && cartItem.product.location.address" class="style-description-small" v-text="cartItem.product.location.address" />
        <p v-if="ticket.getIndexDescriptionString(webshop)" class="style-description-small pre-wrap" v-text="ticket.getIndexDescriptionString(webshop)" />

        <p v-if="scannedAtDescription" class="style-description-small" v-text="scannedAtDescription" />

        <template #right>
            <button class="button text" type="button" @click.stop="markAs">
                <span :class="'style-tag '+statusColor">{{ statusName }}</span>
                <span v-if="hasWrite" class="icon arrow-down-small" />
            </button>
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu.ts';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import type { Order, TicketPublicPrivate } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TicketPrivate, WebshopTicketType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { computed } from 'vue';
import type { OpenTicketHandler } from '../tickets/TicketNavigation';
import type { WebshopManager } from '../WebshopManager';

const props = defineProps<{
    ticket: TicketPublicPrivate;
    order: Order;
    webshopManager: WebshopManager;
    openTicketHandler: OpenTicketHandler;
}>();

const navigation = useNavigationActions();
const context = useContext();
const organization = useOrganization();
const webshop = computed(() => props.webshopManager.preview);
// todo: multiple item support needed!
const cartItem = computed(() => props.ticket.items[0]);
const name = computed(() => props.ticket.getTitle());
const auth = useAuth();

const scannedAtDescription = computed(() => {
    if (!props.ticket.scannedAt) {
        return $t('%1MZ');
    }
    if (!props.ticket.scannedBy) {
        return $t('%1JT', { 'date-time': Formatter.dateTime(props.ticket.scannedAt) });
    }
    return $t('%1JU', { 'date-time': Formatter.dateTime(props.ticket.scannedAt), 'name': props.ticket.scannedBy });
});

const isSingle = computed(() => webshop.value.meta.ticketType === WebshopTicketType.SingleTicket);
const hasWrite = computed(() => {
    return auth.canAccessWebshopTickets(webshop.value, PermissionLevel.Write);
});

async function openTicket() {
    if (!hasWrite.value) {
        await download();
        return;
    }
    await props.openTicketHandler(props.ticket, props.order, navigation);
}

function openMenu(clickEvent: MouseEvent) {
    const contextMenu = new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('%Ob'),
                disabled: !hasWrite.value,
                action: () => {
                    openTicket().catch(reportCaughtException('browser.dashboard.ticket_row'));
                    return true;
                },
            }),
            new ContextMenuItem({
                name: $t('%1JV'),
                disabled: !hasWrite.value,
                childMenu: getMarkAsMenu(),
            }),
            new ContextMenuItem({
                name: $t('%1JW'),
                action: () => {
                    download().catch(reportCaughtException('browser.dashboard.ticket_row'));
                    return true;
                },
                icon: 'download',
            }),
        ],
    ]);
    contextMenu.show({ clickEvent }).catch(reportCaughtException('browser.navigation.context_menu'));
}

function markAs(event: MouseEvent) {
    if (!hasWrite.value) {
        return;
    }
    const el: HTMLElement = (event.currentTarget as HTMLElement).querySelector('.right') ?? event.currentTarget as HTMLElement;
    const contextMenu = getMarkAsMenu();
    contextMenu.show({ button: el, xPlacement: 'left' }).catch(reportCaughtException('browser.navigation.context_menu'));
}

function getMarkAsMenu() {
    return new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('%V1'),
                selected: !!props.ticket.scannedAt,
                action: () => {
                    props.webshopManager.tickets.putPatch(TicketPrivate.patch({
                        id: props.ticket.id,
                        secret: props.ticket.secret, // needed for lookups
                        scannedAt: new Date(),
                        scannedBy: context.value.user?.firstName ?? null,
                    })).catch(reportCaughtException('browser.dashboard.ticket_row'));
                    return true;
                },
            }),
            new ContextMenuItem({
                name: $t('%1MZ'),
                selected: !props.ticket.scannedAt,
                action: () => {
                    props.webshopManager.tickets.putPatch(TicketPrivate.patch({
                        id: props.ticket.id,
                        secret: props.ticket.secret, // needed for lookups
                        scannedAt: null,
                        scannedBy: null,
                    })).catch(reportCaughtException('browser.dashboard.ticket_row'));
                    return true;
                },
            }),
        ],
    ]);
}

const statusName = computed(() => props.ticket.scannedAt ? $t('%V1') : $t('%1MZ'));
const statusColor = computed(() => props.ticket.scannedAt ? '' : 'gray');

async function download() {
    const TicketBuilder = (await import(
        /* webpackChunkName: "TicketBuilder" */
        /* webpackPrefetch: true */
        '@stamhoofd/ticket-builder',
    )).TicketBuilder;

    const builder = new TicketBuilder([props.ticket], webshop.value, organization.value!, props.order ?? undefined);
    await builder.download();
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.ticket-index {
    @extend %style-definition-label;
    display: inline-block;
}
</style>
