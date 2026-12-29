<template>
    <STGridItem :selectable="canClick" :show-arrow="feeBalanceItem !== null" class="price-grid" @click="clickHandler" v-on="canEdit ? { contextmenu: showContextMenu } : {}">
        <template #left>
            <STThumbnail :icon="getBalanceItemTypeIcon(item.type)" variant="gray" size="large" :count="item.amount > 1 ? item.amount : null" />
        </template>

        <BalanceItemTitleBox :item="item" :is-payable="isPayable" :exclude-vat="excludeVat" />

        <template v-if="item.status === BalanceItemStatus.Canceled || item.amount" #middleRight>
            <p v-if="item.status === BalanceItemStatus.Canceled" class="style-price-base negative">
                -
            </p>

            <p v-else class="style-price-base">
                {{ formatFloat(item.amount) }}
            </p>
        </template>

        <template #right>
            <p v-if="!item.isDue" v-tooltip="item.dueAt ? $t('%gf', {date: formatDate(item.dueAt)}) : undefined" class="style-price-base disabled style-tooltip">
                ({{ formatPrice(displayPrice) }})
            </p>
            <p v-else class="style-price-base" :class="{negative: displayPrice < 0}">
                {{ formatPrice(displayPrice) }}
            </p>

            <p v-if="item.pricePaid < 0 && item.payablePriceWithVAT < 0" class="style-price-base negative small">
                {{ $t('%1UY', {price: formatPrice(-item.pricePaid )}) }}
            </p>

            <p v-else-if="item.pricePaid < 0" class="style-price-base negative small">
                {{ $t('%1Kc', {price: formatPrice(-item.pricePaid )}) }}
            </p>

            <p v-if="item.pricePaid > 0" class="style-price-base negative small">
                {{ $t('%gi', {price: formatPrice(-item.pricePaid )}) }}
            </p>

            <p v-if="item.pricePending < 0" class="style-price-base disabled negative small">
                {{ $t('%1Kd', {price: formatPrice(-item.pricePending)}) }}
            </p>

            <p v-if="item.pricePending > 0" class="style-price-base disabled negative small">
                {{ $t('%gj', {price: formatPrice(-item.pricePending)}) }}
            </p>
        </template>
    </STGridItem>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '#errors/reportCaughtException';
import { useContext } from '#hooks/useContext.ts';
import STGridItem from '#layout/STGridItem.vue';

import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import type { AutoEncoderPatchType, Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray } from '@stamhoofd/common-encoding';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { GroupedBalanceItems } from '@stamhoofd/structures';
import { BalanceItem, BalanceItemStatus, BalanceItemWithPayments, getBalanceItemTypeIcon } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';
import { computed } from 'vue';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import BalanceItemTitleBox from './BalanceItemTitleBox.vue';
import { useShowBalanceItemFees } from './hooks/useShowBalanceItemFees.ts';

const props = withDefaults(
    defineProps<{
        item: BalanceItem | GroupedBalanceItems;
        isPayable: boolean;
        hasWrite?: boolean;

        /**
         * Show the price excluding VAT (used together with a separate VAT overview).
         */
        excludeVat?: boolean;
    }>(),
    {
        hasWrite: true,
        excludeVat: false,
    },
);

const context = useContext();
const present = usePresent();
const { canShowFees, showFees } = useShowBalanceItemFees();

const displayPrice = computed(() => props.excludeVat ? props.item.payablePriceWithoutVAT : props.item.payablePriceWithVAT);

const canEdit = computed(() => {
    return props.hasWrite && !props.isPayable && props.item instanceof BalanceItem;
});

/**
 * The balance item with fees of which the payer can see the payments
 */
const feeBalanceItem = computed(() => {
    if (!props.isPayable) {
        return null;
    }
    const items = props.item instanceof BalanceItem ? [props.item] : props.item.items;
    return items.length === 1 && canShowFees(items[0]) ? items[0] : null;
});

const canClick = computed(() => canEdit.value || feeBalanceItem.value !== null);

async function clickHandler() {
    if (feeBalanceItem.value) {
        showFees({ balanceItemId: feeBalanceItem.value.id, title: feeBalanceItem.value.itemTitle });
        return;
    }

    if (!canEdit.value) {
        return;
    }

    if (props.item instanceof BalanceItem) {
        await editBalanceItem(props.item);
    }

    // todo: implement for GroupedBalanceItems
}

function showContextMenu(event: MouseEvent) {
    if (!(props.item instanceof BalanceItem)) {
        return;
    }
    event.preventDefault();

    const item = props.item;

    const destructiveItems: ContextMenuItem[] = [];
    if (item.pricePaid === 0 && item.pricePending === 0) {
        destructiveItems.push(new ContextMenuItem({
            name: $t('%CJ'),
            icon: 'trash',
            destructive: true,
            action: () => {
                deleteBalanceItem(item).catch(reportCaughtException('browser.components.balance_item_row'));
                return true;
            },
        }));
    } else if (item.status !== BalanceItemStatus.Canceled) {
        destructiveItems.push(new ContextMenuItem({
            name: $t('%1Lh'),
            icon: 'canceled',
            destructive: true,
            action: () => {
                cancelBalanceItem(item).catch(reportCaughtException('browser.components.balance_item_row'));
                return true;
            },
        }));
    }

    const menu = new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('%f9'),
                icon: 'edit',
                action: () => {
                    editBalanceItem(item).catch(reportCaughtException('browser.components.balance_item_row'));
                    return true;
                },
            }),
            new ContextMenuItem({
                name: $t('%KK'),
                icon: 'copy',
                action: () => {
                    duplicateBalanceItem(item).catch(reportCaughtException('browser.components.balance_item_row'));
                    return true;
                },
            }),
        ],
        destructiveItems,
    ]);
    menu.show({ clickEvent: event }).catch(reportCaughtException('browser.navigation.context_menu'));
}

async function editBalanceItem(balanceItem: BalanceItem) {
    const component = AsyncComponent(() => import('#payments/EditBalanceItemView.vue'), {
        balanceItem,
        isNew: false,
    });
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: component,
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function duplicateBalanceItem(balanceItem: BalanceItem) {
    const duplicate = balanceItem.clone();
    duplicate.id = uuidv4();

    // Reset payment/invoice state so the duplicate starts as a fresh, fully payable item
    duplicate.pricePaid = 0;
    duplicate.pricePending = 0;
    duplicate.priceInvoiced = 0;
    duplicate.paidAt = null;
    duplicate.status = BalanceItemStatus.Due;

    if (duplicate instanceof BalanceItemWithPayments) {
        duplicate.payments = [];
    }

    const component = AsyncComponent(() => import('#payments/EditBalanceItemView.vue'), {
        balanceItem: duplicate,
        isNew: true,
        saveHandler: async () => {
            // Let parent lists know a new balance item was created so they reload
            await GlobalEventBus.sendEvent('balanceItemPatch', duplicate);
        },
    });
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: component,
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function cancelBalanceItem(balanceItem: BalanceItem) {
    if (!(await CenteredMessage.confirm({
        title: $t('%1Jx'),
        confirmText: $t('%1Jy'),
        description: $t('%1Jz'),
    }))) {
        return;
    }

    try {
        await doStatusPatch(BalanceItem.patch({
            status: BalanceItemStatus.Canceled,
        }), balanceItem);
        Toast.success($t('%1Js')).show();
    } catch (e) {
        Toast.fromError(e).show();
    }
}

async function deleteBalanceItem(balanceItem: BalanceItem) {
    if (!(await CenteredMessage.confirm({
        title: $t('%ZnF', { name: balanceItem.itemTitle }),
        confirmText: $t('%CJ'),
        description: $t('%1Fc'),
        availabilityDelay: 2_000,
    }))) {
        return;
    }

    try {
        await doStatusPatch(BalanceItem.patch({
            status: BalanceItemStatus.Hidden,
            price: 0,
        }), balanceItem);
        Toast.success($t('%1Jt')).show();
    } catch (e) {
        Toast.fromError(e).show();
    }
}

async function doStatusPatch(patch: AutoEncoderPatchType<BalanceItem>, balanceItem: BalanceItem) {
    patch.id = balanceItem.id;

    const arr: PatchableArrayAutoEncoder<BalanceItem> = new PatchableArray();
    arr.addPatch(patch);

    const result = await context.value.authenticatedServer.request({
        method: 'PATCH',
        path: '/organization/balance',
        body: arr,
        decoder: new ArrayDecoder(BalanceItemWithPayments as Decoder<BalanceItemWithPayments>),
        shouldRetry: false,
    });

    if (result.data && result.data.length === 1) {
        balanceItem.deepSet(result.data[0]);
        // Let parent lists know so they reload their totals and filtered items
        await GlobalEventBus.sendEvent('balanceItemPatch', result.data[0]);
    }
}
</script>
