<template>
    <SaveView :title="isNew ? $t(`%Rh`) : $t(`%17j`)" :disabled="!hasChanges" @save="save">
        <h1 v-if="isNew">
            {{ $t('%Rh') }}
        </h1>
        <h1 v-else>
            {{ $t(`%17j`) }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />
        <STInputBox error-fields="name" :error-box="errors.errorBox" :title="$t(`%1Os`)">
            <input ref="firstInput" v-model="name" v-autofocus="isNew" class="input" type="text" autocomplete="off" enterkeyhint="next" :placeholder="$t(`%LT`)">
        </STInputBox>

        <STInputBox error-fields="description" :error-box="errors.errorBox" class="max" :title="$t(`%Rx`)">
            <textarea v-model="description" class="input" type="text" autocomplete="off" :placeholder="$t(`%Ry`)" />
        </STInputBox>

        <hr>
        <h2 v-if="isTickets">
            {{ $t('%1t') }}
        </h2>
        <h2 v-else>
            {{ $t('%Rv') }}
        </h2>
        <STList v-model="draggableProducts" :draggable="true">
            <template #item="{item: product}">
                <ProductRow :product="product" :category="patchedCategory" :webshop="patched" @patch="addPatch($event)" @move-up="moveProductUp(product)" @move-down="moveProductDown(product)" />
            </template>
        </STList>

        <p>
            <button class="button text" type="button" @click="addProduct">
                <span class="icon add" />
                <span v-if="isTickets">{{ $t('%Rf') }}</span>
                <span v-else>{{ $t('%Rg') }}</span>
            </button>
        </p>

        <div v-if="!isNew" class="container">
            <hr>
            <h2>
                {{ $t('%LS') }}
            </h2>

            <button class="button secundary danger" type="button" @click="deleteMe">
                <span class="icon trash" />
                <span>{{ $t('%CJ') }}</span>
            </button>
        </div>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType, PatchableArray } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import { useDraggableArrayIds } from '@stamhoofd/components/hooks/useDraggableArray.ts';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import { Category, PrivateWebshop, Product, ProductType, WebshopTicketType } from '@stamhoofd/structures';

import { computed } from 'vue';

import ProductRow from '../products/ProductRow.vue';

const props = defineProps<{
    category: Category;
    isNew: boolean;
    webshop: PrivateWebshop;
    // If we can immediately save this product, then you can create a save handler and pass along the changes.
    saveHandler: ((patch: AutoEncoderPatchType<PrivateWebshop>) => void);
}>();

const errors = useErrors();
const present = usePresent();
const pop = usePop();
const { patch, patched, addPatch: addWebshopPatch, hasChanges } = usePatch(props.webshop);

const isTickets = computed(() => props.webshop.meta.ticketType === WebshopTicketType.Tickets);
const patchedCategory = computed(() => {
    const c = patched.value.categories.find(c => c.id === props.category.id);
    if (c) {
        return c;
    }
    return props.category;
});

const products = computed(() => {
    return patchedCategory.value.productIds.flatMap((id) => {
        const product = patched.value.products.find(p => p.id === id);
        if (product) {
            return [product];
        }
        return [];
    });
});

const name = computed({
    get: () => patchedCategory.value.name,
    set: (name: string) => {
        addCategoryPatch(Category.patch({ name }));
    },
});

const description = computed({
    get: () => patchedCategory.value.description,
    set: (description: string) => {
        addCategoryPatch(Category.patch({ description }));
    },
});

function addProduct() {
    const product = Product.create({
        type: props.webshop.meta.ticketType === WebshopTicketType.Tickets ? ProductType.Ticket : ProductType.Product,
        showStockBelow: null,
    });
    const p = PrivateWebshop.patch({});
    p.products.addPut(product);

    const cp = Category.patch({ id: props.category.id });
    cp.productIds.addPut(product.id);
    p.categories.addPatch(cp);

    present(AsyncComponent(() => import('../products/EditProductView.vue'), { product, webshop: patched.value.patch(p), isNew: true, saveHandler: (patch: AutoEncoderPatchType<PrivateWebshop>) => {
        // Merge both patches
        addPatch(p.patch(patch));

        // TODO: if webshop is saveable: also save it. But maybe that should not happen here but in a special type of emit?
    } }).setDisplayStyle('popup')).catch(reportCaughtException('browser.navigation.present'));
}

function addCategoryPatch(patch: AutoEncoderPatchType<Category>) {
    const p = PrivateWebshop.patch({});
    p.categories.addPatch(Category.patch(Object.assign({}, patch, { id: props.category.id })));
    addPatch(p);
}

function addPatch(patch: AutoEncoderPatchType<PrivateWebshop>) {
    addWebshopPatch(patch);

    // Delete all products that do not exist any longer
    const deleteIds = patchedCategory.value.productIds.flatMap((id) => {
        const product = patched.value.products.find(p => p.id === id);
        if (product) {
            // exists
            return [];
        }
        return [id];
    });

    if (deleteIds.length > 0) {
        // clean up
        const cp = Category.patch({ id: props.category.id });
        for (const id of deleteIds) {
            cp.productIds.addDelete(id);
            console.log('Automatically deleted product from this category: ' + id);
        }
        addCategoryPatch(cp);
    }
}

function save() {
    props.saveHandler(patch.value);
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

async function deleteMe() {
    if (!await CenteredMessage.confirm({
        title: name.value ? $t('%Zn2', { name: name.value }) : $t('Deze categorie verwijderen?'),
        confirmText: $t('%CJ'),
        description: $t('%Zm5'),
        availabilityDelay: 2_000,
    })) {
        return;
    }
    const p = PrivateWebshop.patch({});
    p.categories.addDelete(props.category.id);

    for (const id of props.category.productIds) {
        p.products.addDelete(id);
    }
    props.saveHandler(p);
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

function moveProductUp(product: Product) {
    const index = patchedCategory.value.productIds.findIndex(c => product.id === c);
    if (index === -1 || index === 0) {
        return;
    }

    const moveTo = index - 2;
    const p = Category.patch({});
    p.productIds.addMove(product.id, patchedCategory.value.productIds[moveTo] ?? null);
    addCategoryPatch(p);
}

function moveProductDown(product: Product) {
    const index = patchedCategory.value.productIds.findIndex(c => product.id === c);
    if (index === -1 || index >= patchedCategory.value.productIds.length - 1) {
        return;
    }

    const moveTo = index + 1;
    const p = Category.patch({});
    p.productIds.addMove(product.id, patchedCategory.value.productIds[moveTo]);
    addCategoryPatch(p);
}

const patchProductsArray = (productIds: PatchableArray<string, string, string>) => {
    addCategoryPatch(Category.patch({
        productIds,
    }));
};

const draggableProducts = useDraggableArrayIds(() => products.value, patchProductsArray);

async function shouldNavigateAway() {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
}

defineExpose({
    shouldNavigateAway,
});

</script>
