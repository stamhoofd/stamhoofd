<template>
    <SaveView :title="isNew ? $t(`%ZzW`) : $t(`%Zyb`)" :disabled="!hasChanges && !isNew" :loading="saveLoading" @save="save" v-on="!isNew ? {delete: deleteMe} : {}">
        <h1 v-if="isNew">
            {{ $t('%ZzW') }}
        </h1>
        <h1 v-else>
            {{ $t('%Zyb') }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />

        <ProductPriceBox :product-price="patchedProductPrice" :is-new="isNew" :product="patched" :error-box="errors.errorBox" :validator="errors.validator" @patch="addPatch($event)" />
    </SaveView>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { useDismiss } from '@stamhoofd/browser-navigation';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Product, ProductPrice } from '@stamhoofd/structures';

import { useGetOfficialUitpasSocialTariff } from '@stamhoofd/components/uitpas/useGetOfficialUitpasSocialTariff.ts';
import { computed, ref } from 'vue';
import { useDeleteProductPrice } from '../hooks/useDeleteProductPrice';
import ProductPriceBox from './ProductPriceBox.vue';

const props = defineProps<{
    productPrice: ProductPrice;
    isNew: boolean;
    product: Product;
    // If we can immediately save this product, then you can create a save handler and pass along the changes.
    saveHandler: ((patch: AutoEncoderPatchType<Product>) => void);
}>();
const errors = useErrors();
const dismiss = useDismiss();
const { deleteProductPrice } = useDeleteProductPrice();
const { getOfficialUitpasSocialTariff } = useGetOfficialUitpasSocialTariff();

const { patch, hasChanges, patched, addPatch } = usePatch(props.product);

const saveLoading = ref(false);

const patchedProductPrice = computed(() => {
    const c = patched.value.prices.find(c => c.id === props.productPrice.id);
    if (c) {
        return c;
    }
    return props.productPrice;
});

function addPricePatch(patch: AutoEncoderPatchType<ProductPrice>, productPriceId: string = patchedProductPrice.value.id) {
    const p = Product.patch({});
    p.prices.addPatch(ProductPrice.patch(Object.assign({}, patch, { id: productPriceId })));
    addPatch(p);
}

function getUitpasBasePrice(product: Product, productPrice: ProductPrice) {
    return product.prices.find(p => p.id === productPrice.uitpasBaseProductPriceId)?.price;
}

/** The social tariffs that UiTPAS has to calculate again, because the event or the base price changed */
function getOutdatedUitpasTariffs() {
    const { product } = props;
    return patched.value.prices.filter((productPrice) => {
        if (!productPrice.uitpasBaseProductPriceId) {
            return false;
        }
        const original = product.prices.find(p => p.id === productPrice.id);
        return patched.value.uitpasEvent?.url !== product.uitpasEvent?.url
            || original?.uitpasBaseProductPriceId !== productPrice.uitpasBaseProductPriceId
            || getUitpasBasePrice(product, productPrice) !== getUitpasBasePrice(patched.value, productPrice);
    });
}

async function save() {
    const isValid = await errors.validator.validate();
    if (!isValid) {
        return;
    }

    const outdatedTariffs = getOutdatedUitpasTariffs();
    if (patched.value.uitpasEvent && outdatedTariffs.length > 0) {
        saveLoading.value = true;
        const uitpasEventUrl = patched.value.uitpasEvent.url;
        try {
            for (const productPrice of outdatedTariffs) {
                const newReducedPrice = await getOfficialUitpasSocialTariff(uitpasEventUrl, getUitpasBasePrice(patched.value, productPrice) ?? 0);
                addPricePatch(ProductPrice.patch({ id: productPrice.id, price: newReducedPrice }), productPrice.id);
            }
        } catch (e) {
            // Saving without the social tariff would sell it for the wrong price
            if (!Request.isAbortError(e)) {
                Toast.fromError(e).show();
            }
            return;
        } finally {
            saveLoading.value = false;
        }
    }
    props.saveHandler(patch.value);
    dismiss({ force: true })?.catch(reportCaughtException('browser.navigation.dismiss'));
}

async function deleteMe() {
    const p = await deleteProductPrice(props.product, props.productPrice);
    if (!p) {
        return;
    }
    props.saveHandler(p);
    dismiss({ force: true })?.catch(reportCaughtException('browser.navigation.dismiss'));
}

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
