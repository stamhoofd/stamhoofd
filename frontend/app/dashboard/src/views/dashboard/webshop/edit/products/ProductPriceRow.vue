<template>
    <STListItem v-long-press="(e: MouseEvent) => showContextMenu(e)" :selectable="true" class="right-description right-stack" @click="editPrice()" @contextmenu.prevent="showContextMenu">
        <h3 class="style-title-list product-price-title">
            <span>{{ productPrice.name || 'Naamloos' }}</span>
            <img v-if="productPrice.uitpasBaseProductPriceId !== null" src="@stamhoofd/assets/images/illustrations/uitpas.svg" class="uitpas-logo">
        </h3>
        <p v-if="productPrice.hidden" class="style-description-small">
            {{ $t('%UC') }}
        </p>
        <p v-if="productPrice.isSoldOut" class="style-description-small">
            {{ $t('%12p') }}
        </p>
        <p v-else-if="productPrice.stock" class="style-description-small">
            {{ $t('%U3', {stock: pluralText(productPrice.remainingStock ?? 0, $t('%12Q'), $t('%12S'))}) }}
        </p>

        <template #right>
            <span><template v-if="productPrice.discountPrice">
                      {{ formatPrice(productPrice.discountPrice) }} /
                  </template>
                {{ formatPrice(productPrice.price) }}</span>
            <span class="button icon drag gray" @click.stop @contextmenu.stop />
            <span class="icon arrow-right-small gray" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu.ts';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import type { Product, ProductPrice } from '@stamhoofd/structures';

import { useDeleteProductPrice } from '../hooks/useDeleteProductPrice';

const props = defineProps<{ productPrice: ProductPrice; product: Product }>();
const { deleteProductPrice } = useDeleteProductPrice();

const emits = defineEmits<{ (e: 'patch', patch: AutoEncoderPatchType<Product>): void; (e: 'move-up'): void; (e: 'move-down'): void }>();

const present = usePresent();

function editPrice() {
    present(AsyncComponent(() => import('./EditProductPriceView.vue'), { product: props.product, productPrice: props.productPrice, isNew: false, saveHandler: (patch: AutoEncoderPatchType<Product>) => {
        emits('patch', patch);

        // TODO: if webshop is saveable: also save it. But maybe that should not happen here but in a special type of emit?
    } }).setDisplayStyle('popup')).catch(reportCaughtException('browser.navigation.present'));
}

function moveUp() {
    emits('move-up');
}

function moveDown() {
    emits('move-down');
}

async function doDelete() {
    const p = await deleteProductPrice(props.product, props.productPrice);
    if (!p) {
        return;
    }
    emits('patch', p);
}

function showContextMenu(event: MouseEvent) {
    const menu = new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('%11f'),
                icon: 'arrow-up',
                action: () => {
                    moveUp();
                    return true;
                },
            }),
            new ContextMenuItem({
                name: $t('%11g'),
                icon: 'arrow-down',
                action: () => {
                    moveDown();
                    return true;
                },
            }),
        ],
        [
            new ContextMenuItem({
                name: $t('%CJ'),
                destructive: true,
                icon: 'trash',
                action: () => {
                    doDelete().catch(reportCaughtException('browser.dashboard.product_price_row'));
                    return true;
                },
            }),
        ],
    ]);
    menu.show({ clickEvent: event }).catch(reportCaughtException('browser.navigation.context_menu'));
}
</script>

<style lang="scss" scoped>
.product-price-title {
    display: flex;
    align-items: center;
    gap: 8px;

    .uitpas-logo {
        height: 20px;
        width: auto;
        flex-shrink: 0;
    }
}
</style>
