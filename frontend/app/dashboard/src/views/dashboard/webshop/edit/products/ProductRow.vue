<template>
    <STListItem v-long-press="(e: MouseEvent) => showContextMenu(e)" :selectable="true" class="right-stack" @click="editProduct()" @contextmenu.prevent="showContextMenu">
        <template #left>
            <img v-if="imageSrc" :src="imageSrc" :width="imageResolution.width" :height="imageResolution.height" class="product-row-image">
        </template>

        <h2 class="style-title-list">
            {{ product.name }}
        </h2>
        <p v-if="product.isEnabledTextLong" class="style-description">
            {{ product.isEnabledTextLong }}
        </p>
        <p v-if="product.stockText" class="style-description">
            {{ product.stockText }}
        </p>
        <p>
            <span class="style-tag">
                {{ formatPrice(price) }}
            </span>
        </p>

        <template #right>
            <STButton v-tooltip="$t('%GZ')" variant="icon" icon="more" class="gray hide-smartphone" :label="$t('%GZ')" @click.stop.prevent="showContextMenuAtButton" />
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
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu.ts';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import type { Product } from '@stamhoofd/structures';
import { Category, PrivateWebshop, WebshopMetaData } from '@stamhoofd/structures';
import { OrderLimit, OrderLimitSelection } from '@stamhoofd/structures/webshops/OrderLimit.js';
import { v4 as uuidv4 } from 'uuid';

import { computed } from 'vue';

const props = withDefaults(defineProps<{
    product: Product;
    category?: Category | null;
    webshop: PrivateWebshop;
}>(), {
    category: null,
});

const present = usePresent();
const imageSrc = computed(() => imageResolution.value?.file?.getPublicPath());
const imageResolution = computed(() => props.product.images[0]?.getResolutionForSize(80, 80));

const emits = defineEmits<{
    (e: 'patch', patch: AutoEncoderPatchType<PrivateWebshop>): void;
    (e: 'move-up'): void;
    (e: 'move-down'): void;
}>();

function editProduct() {
    present(AsyncComponent(() => import('./EditProductView.vue'), { product: props.product, webshop: props.webshop, isNew: false, saveHandler: (patch: AutoEncoderPatchType<PrivateWebshop>) => {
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

function duplicate() {
    const duplicatedProduct = props.product.clone();
    duplicatedProduct.clearStock();
    duplicatedProduct.id = uuidv4();
    // Only one of both products has the setting
    duplicatedProduct.incompatibleProductIds = props.webshop.getIncompatibleProducts(props.product).map(p => p.id);

    // while name is in use
    // Remove and get number at end of duplicated product, default to 1
    let counter = 0;
    while (props.webshop.products.find(p => p.name === duplicatedProduct.name) && counter < 100) {
        const endNumber = parseInt(duplicatedProduct.name.match(/\d+$/)?.[0] ?? '1');
        duplicatedProduct.name = duplicatedProduct.name.replace(/\d+$/, '') + (endNumber + 1);
        counter++;
    }

    const webshopPatch = PrivateWebshop.patch({
        id: props.webshop.id,
    });
    webshopPatch.products.addPut(duplicatedProduct, props.product.id);

    if (props.category) {
        const categoryPatch = Category.patch({
            id: props.category.id,
        });
        categoryPatch.productIds.addPut(duplicatedProduct.id, props.product.id);
        webshopPatch.categories.addPatch(categoryPatch);
    }

    // The copy counts towards the same maximums
    const meta = WebshopMetaData.patch({});
    for (const limit of props.webshop.meta.orderLimits) {
        if (limit.selection?.productIds.includes(props.product.id)) {
            const selection = OrderLimitSelection.patch({});
            selection.productIds.addPut(duplicatedProduct.id);
            meta.orderLimits.addPatch(OrderLimit.patch({ id: limit.id, selection }));
        }
    }
    if (meta.orderLimits.changes.length > 0) {
        webshopPatch.meta = meta;
    }
    emits('patch', webshopPatch);
}

async function doDelete() {
    if (!(await CenteredMessage.confirm({
        title: props.product.name ? $t('%Zn2', { name: props.product.name }) : $t('Dit artikel verwijderen?'),
        confirmText: $t('%CJ'),
        description: $t('%Zm6'),
        availabilityDelay: 2_000,
    }))) {
        return;
    }
    const webshopPatch = PrivateWebshop.patch({
        id: props.webshop.id,
    });
    webshopPatch.products.addDelete(props.product.id);

    if (props.category) {
        const categoryPatch = Category.patch({
            id: props.category.id,
        });
        categoryPatch.productIds.addDelete(props.product.id);
        webshopPatch.categories.addPatch(categoryPatch);
    }
    emits('patch', webshopPatch);
}

const price = computed(() => props.product.prices[0].price);

function showContextMenu(event: MouseEvent) {
    showContextMenuAt({ clickEvent: event });
}

function showContextMenuAtButton(event: MouseEvent) {
    showContextMenuAt({ button: event.currentTarget as HTMLElement });
}

function showContextMenuAt(position: { clickEvent?: TouchEvent | MouseEvent; button?: HTMLElement }) {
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
                name: $t('%KK'),
                icon: 'copy',
                action: () => {
                    duplicate();
                    return true;
                },
            }),
            ...(props.category && props.webshop.categories.length >= 2
                ? [
                        new ContextMenuItem({
                            name: $t('%HB'),
                            childMenu: new ContextMenu([
                                props.webshop.categories.flatMap((c) => {
                                    if (!props.category || c.id === props.category.id) {
                                        return [];
                                    }
                                    return [new ContextMenuItem({
                                        name: c.name,
                                        action: () => {
                                            const categoryPatch = Category.patch({
                                                id: c.id,
                                            });
                                            categoryPatch.productIds.addPut(props.product.id);

                                            const categoryPatch2 = Category.patch({
                                                id: props.category!.id,
                                            });
                                            categoryPatch2.productIds.addDelete(props.product.id);

                                            const webshopPatch = PrivateWebshop.patch({
                                                id: props.webshop.id,
                                            });
                                            webshopPatch.categories.addPatch(categoryPatch);
                                            webshopPatch.categories.addPatch(categoryPatch2);
                                            emits('patch', webshopPatch);
                                            return true;
                                        },
                                    })];
                                }),
                            ]),
                        }),
                    ]
                : []),
        ],
        [
            new ContextMenuItem({
                name: $t('%CJ'),
                destructive: true,
                icon: 'trash',
                action: () => {
                    doDelete().catch(reportCaughtException('browser.dashboard.product_row'));
                    return true;
                },
            }),
        ],
    ]);
    menu.show(position).catch(reportCaughtException('browser.navigation.context_menu'));
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

.product-row-image {
    max-width: 80px;
    height: auto;
    margin: -5px 0;
    border-radius: $border-radius;

    @media (max-width: 550px) {
        max-width: 50px;
    }
}
</style>
