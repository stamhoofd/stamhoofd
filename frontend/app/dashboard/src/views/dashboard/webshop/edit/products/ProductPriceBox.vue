<template>
    <div>
        <STInputBox v-if="!isSingle" error-fields="name" :error-box="errorBox" :title="$t(`%1Os`)">
            <input ref="firstInput" v-model="name" class="input" type="text" autocomplete="off" :placeholder="$t(`%Sk`)">
        </STInputBox>

        <STInputBox error-fields="price" :error-box="errorBox" :title="$t(`%1IP`)">
            <LoadingInputBox :loading="uitpasSocialTariffLoading">
                <PriceInput v-model="price" :min="allowCustomPrice ? ProductPrice.customPriceMinimum : null" :placeholder="$t(`%1Mn`)" :disabled="!!product.uitpasEvent && enableUitpasSocialTariff" />
            </LoadingInputBox>
            <p v-if="!!product.uitpasEvent" class="style-description-small">
                {{ $t('%1AL') }}
            </p>
        </STInputBox>

        <STList>
            <STListItem v-if="customPricePossible" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="allowCustomPrice" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%Zkl') }}
                </h3>

                <p v-if="allowCustomPrice" class="style-description-small">
                    {{ $t("%Zkg") }}
                </p>

                <p v-if="customPriceIncludesExtraCosts" class="style-description-small">
                    {{ $t('%aUV') }}
                </p>

                <template v-if="allowCustomPrice" #right>
                    <STButton v-tooltip="$t('%GZ')" variant="icon" icon="more" class="gray" :label="$t('%GZ')" data-testid="custom-price-menu-button" @click.stop.prevent="showCustomPriceMenu" />
                </template>
            </STListItem>

            <STListItem v-if="discountPossible" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="useDiscount" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%U7') }}
                </h3>

                <p v-if="useDiscount" class="style-description-small" @click.stop.prevent>
                    {{ $t("%U9") }}
                </p>

                <div v-if="useDiscount" class="split-inputs option" @click.stop.prevent>
                    <PriceInputBox v-model="discountPrice" error-fields="discountPrice" :error-box="errorBox" :title="$t(`%UA`)" :min="null" :placeholder="$t(`%1Mn`)" :validator="validator" />

                    <NumberInputBox v-model="discountAmount" error-fields="discountAmount" :error-box="errorBox" :title="$t(`%UB`)" :min="2" :stepper="true" :placeholder="$t(`%1Mn`)" :validator="errors.validator" />
                </div>
            </STListItem>

            <STListItem v-if="!isSingle || hidden" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="hidden" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%Ti') }}
                </h3>
                <p v-if="hidden" class="style-description-small">
                    {{ $t('%U8') }}
                </p>
            </STListItem>

            <STListItem v-if="useStock || !isSingle" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="useStock" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%TN', {stock: usedStock.toString()}) }}
                </h3>

                <p v-if="useStock" class="style-description-small">
                    {{ $t('%TO') }}
                </p>

                <div v-if="useStock" class="split-inputs option" @click.stop.prevent>
                    <NumberInputBox v-model="stock" title="" error-fields="stock" :error-box="errorBox" :validator="errors.validator" />
                </div>
            </STListItem>

            <STListItem v-if="((uitpasAvailable && !isSingle) || enableUitpasSocialTariff) && !allowCustomPrice" :selectable="true" element-name="label" :disabled="productPricesAvailableForUitpasBaseProductPrice.length === 0">
                <template #left>
                    <Checkbox v-model="enableUitpasSocialTariff" :disabled="productPricesAvailableForUitpasBaseProductPrice.length === 0" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%1AM') }}
                </h3>

                <p v-if="productPricesAvailableForUitpasBaseProductPrice.length === 0" class="style-description-small">
                    {{ patchedProduct.prices.some(p => p.uitpasBaseProductPriceId === patchedProductPrice.id) ? $t('%1AN') : $t('%1AO') }}
                </p>

                <STInputBox v-if="uitpasBaseProductPriceId" error-fields="uitpasBaseProductPriceId" :error-box="errorBox" :title="$t('%1AP')">
                    <Dropdown v-model="uitpasBaseProductPriceId">
                        <option v-for="item in productPricesAvailableForUitpasBaseProductPrice" :key="item.id" :value="item.id">
                            {{ item.name ? item.name + ' (' + formatPrice(item.price) + ')' : formatPrice(item.price) }}
                        </option>
                    </Dropdown>

                    <p class="style-description-small">
                        {{ $t('%1AQ') }}
                    </p>
                </STInputBox>
            </STListItem>

            <STCheckboxListItem v-if="enableUitpasSocialTariff && hasExtraCosts" v-model="uitpasReducesExtraCosts" :title="$t(`Kansentarief ook toepassen op keuzemenu's en zetels`)" :description="uitpasReducesExtraCostsDescription" data-testid="uitpas-extra-costs-checkbox">
                <PermyriadInputBox v-if="!product.uitpasEvent" v-model="uitpasExtraCostsDiscount" error-fields="uitpasExtraCostsDiscount" :error-box="errorBox" :title="$t('Korting op de meerprijs')" :validator="errors.validator" />
            </STCheckboxListItem>
        </STList>
    </div>
</template>

<script lang="ts" setup>
import type { AutoEncoderPatchType, PartialWithoutMethods } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import type { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import type { Validator } from '@stamhoofd/components/errors/Validator';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import Dropdown from '@stamhoofd/components/inputs/Dropdown.vue';
import NumberInputBox from '@stamhoofd/components/inputs/NumberInputBox.vue';
import PermyriadInputBox from '@stamhoofd/components/inputs/PermyriadInputBox.vue';
import PriceInput from '@stamhoofd/components/inputs/PriceInput.vue';
import PriceInputBox from '@stamhoofd/components/inputs/PriceInputBox.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import LoadingInputBox from '@stamhoofd/components/navigation/LoadingInputBox.vue';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { useGetOfficialUitpasSocialTariff } from '@stamhoofd/components/uitpas/useGetOfficialUitpasSocialTariff.ts';
import { useGoToUitpasConfiguration } from './useGoToUitpasConfiguration.ts';
import { Product, ProductPrice } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import { computed, onMounted, ref, watch } from 'vue';
import useUitpasAvailable from '../../../../../composables/useUitpasAvailable.ts';

const { getOfficialUitpasSocialTariff } = useGetOfficialUitpasSocialTariff();

const props = defineProps<{
    errorBox: ErrorBox | null;
    validator: Validator | null;
    productPrice: ProductPrice;
    product: Product;
    isNew: boolean;
}>();

const emits = defineEmits<{ (e: 'patch', patch: AutoEncoderPatchType<Product>): void }>();

const errors = useErrors({ validator: props.validator });

const patchedProductPrice = computed(() => props.productPrice);
const patchedProduct = computed(() => props.product);
function addProductPatch(patch: PartialWithoutMethods<AutoEncoderPatchType<Product>>) {
    emits('patch', Product.patch({ id: props.product.id }).patch(Product.patch(patch)));
}
const { goToUitpasConfiguration } = useGoToUitpasConfiguration(patchedProduct, addProductPatch);

const uitpasSocialTariffLoading = ref(false);

const discountPossible = computed(() => {
    // Not possible for a UiTPAS social tariff or when the customer chooses the price
    return !patchedProductPrice.value.uitpasBaseProductPriceId && !patchedProductPrice.value.allowCustomPrice;
});

const customPricePossible = computed(() => {
    // Not possible for a UiTPAS social tariff or its base price: those prices are calculated and verified
    return !patchedProductPrice.value.uitpasBaseProductPriceId
        && !patchedProduct.value.prices.some(p => p.uitpasBaseProductPriceId === patchedProductPrice.value.id);
});

onMounted(async () => {
    if (props.isNew) {
        await updateUitpasSocialTariff();
    }
    // if not new, we display the cached price
});

const name = computed({
    get: () => patchedProductPrice.value.name,
    set: (name: string) => {
        addPricePatch(ProductPrice.patch({ name }));
    },
});

const allowCustomPrice = computed({
    get: () => patchedProductPrice.value.allowCustomPrice,
    set: (allowCustomPrice: boolean) => {
        if (allowCustomPrice) {
            // A quantity discount would silently override the chosen price
            useDiscount.value = false;
        }
        addPricePatch(ProductPrice.patch({ allowCustomPrice, customPriceIncludesExtraCosts: false }));
    },
});

const customPriceIncludesExtraCosts = computed({
    get: () => patchedProductPrice.value.includesExtraCosts,
    set: (customPriceIncludesExtraCosts: boolean) => {
        addPricePatch(ProductPrice.patch({ customPriceIncludesExtraCosts }));
    },
});

function showCustomPriceMenu(event: MouseEvent) {
    new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('%aU4'),
                selected: customPriceIncludesExtraCosts.value,
                action: () => {
                    customPriceIncludesExtraCosts.value = !customPriceIncludesExtraCosts.value;
                },
            }),
        ],
    ]).show({
        button: event.currentTarget as HTMLElement,
        xPlacement: 'left',
        yPlacement: 'bottom',
    }).catch(reportCaughtException('browser.navigation.context_menu'));
}

const price = computed({
    get: () => patchedProductPrice.value.price,
    set: (price: number) => {
        addPricePatch(ProductPrice.patch({ price }));
    },
});

const discountAmount = computed({
    get: () => patchedProductPrice.value.discountAmount,
    set: (discountAmount: number) => {
        addPricePatch(ProductPrice.patch({ discountAmount }));
    },
});

const discountPrice = computed({
    get: () => patchedProductPrice.value.discountPrice,
    set: (discountPrice: number | null) => {
        addPricePatch(ProductPrice.patch({ discountPrice }));
    },
});

const useDiscount = computed({
    get: () => patchedProductPrice.value.discountPrice !== null,
    set: (value: boolean) => {
        if (value === useDiscount.value) {
            return;
        }
        if (value) {
            discountPrice.value = price.value;
        } else {
            discountPrice.value = null;
        }
    },
});

const hidden = computed({
    get: () => patchedProductPrice.value.hidden,
    set: (hidden: boolean) => {
        addPricePatch(ProductPrice.patch({ hidden }));
    },
});

const useStock = computed({
    get: () => patchedProductPrice.value.stock !== null,
    set: (useStock: boolean) => {
        addPricePatch(ProductPrice.patch({ stock: useStock ? (patchedProductPrice.value.stock ?? patchedProductPrice.value.stock ?? (patchedProductPrice.value.usedStock || 10)) : null }));
    },
});

const stock = computed({
    get: () => patchedProductPrice.value.stock,
    set: (stock: number | null) => {
        addPricePatch(ProductPrice.patch({ stock }));
    },
});

const usedStock = computed(() => patchedProductPrice.value.usedStock);

function addPricePatch(patch: AutoEncoderPatchType<ProductPrice>) {
    const p = Product.patch({});
    p.prices.addPatch(ProductPrice.patch(Object.assign({}, patch, { id: patchedProductPrice.value.id })));
    emits('patch', p);
}

const isSingle = computed(() => patchedProduct.value.prices.length <= 1);
const uitpasAvailable = useUitpasAvailable();

const uitpasBaseProductPriceId = computed({
    get: () => patchedProductPrice.value.uitpasBaseProductPriceId,
    set: (value: string | null) => {
        if (value === patchedProductPrice.value.uitpasBaseProductPriceId) {
            return; // no change
        }
        if (value) {
            if (!name.value) {
                // If no name is set for this price, we suggest the name UiTPAS kansentarief.
                name.value = $t('%a8V');
            }
            useDiscount.value = false; // Disable discount if uitpas social tariff is enabled
        }
        addPricePatch(ProductPrice.patch({ uitpasBaseProductPriceId: value }));
        if (value === null) {
            uitpasReducesExtraCosts.value = false;
        }
    },
});

const hasExtraCosts = computed(() => patchedProduct.value.optionMenus.length > 0 || patchedProduct.value.seatingPlanId !== null);

const uitpasReducesExtraCosts = computed({
    get: () => patchedProductPrice.value.reducesExtraCosts,
    set: (uitpasReducesExtraCosts: boolean) => {
        addPricePatch(ProductPrice.patch({ uitpasReducesExtraCosts }));
    },
});

const uitpasReducesExtraCostsDescription = computed(() => {
    if (patchedProduct.value.uitpasEvent) {
        return $t('UiTPAS berekent het kansentarief dan op de volledige prijs, inclusief de meerprijs van keuzes en zetels.');
    }
    if (uitpasReducesExtraCosts.value) {
        return $t('Iemand met kansentarief krijgt {percentage} korting op de meerprijs van keuzes en zetels.', { percentage: Formatter.percentage(uitpasExtraCostsDiscount.value) });
    }
    return $t('Iemand met kansentarief krijgt dan ook korting op de meerprijs van keuzes en zetels.');
});

const uitpasExtraCostsDiscount = computed({
    get: () => patchedProductPrice.value.uitpasExtraCostsDiscount,
    set: (uitpasExtraCostsDiscount: number) => {
        addPricePatch(ProductPrice.patch({ uitpasExtraCostsDiscount }));
    },
});

watch(uitpasBaseProductPriceId, updateUitpasSocialTariff);

async function updateUitpasSocialTariff() {
    if (!uitpasBaseProductPriceId.value) {
        // If no uitpas base product price is set, we do not need to update the social tariff.
        return;
    }
    if (patchedProduct.value.uitpasEvent) {
        // official flow
        uitpasSocialTariffLoading.value = true;
        const basePrice = patchedProduct.value.prices.find(p => p.id === uitpasBaseProductPriceId.value)?.price ?? 0;
        try {
            price.value = await getOfficialUitpasSocialTariff(patchedProduct.value.uitpasEvent.url, basePrice);
        } catch (e) {
            if (!Request.isAbortError(e)) {
                Toast.fromError(e).show();
            }
        } finally {
            uitpasSocialTariffLoading.value = false;
        }
    }
}

const enableUitpasSocialTariff = computed({
    get: () => uitpasBaseProductPriceId.value !== null,
    set: (isUitpasSocialTariff: boolean) => {
        if (!isUitpasSocialTariff) {
            uitpasBaseProductPriceId.value = null;
            return;
        }
        if (uitpasBaseProductPriceId.value) {
            // Already enabled, no need to do anything
            return;
        }
        goToUitpasConfiguration(async (navigationActions?: NavigationActions) => {
            if (navigationActions) {
                await navigationActions.dismiss();
            }
            if (!name.value) {
                name.value = $t('%a8V');
            }
            uitpasBaseProductPriceId.value = productPricesAvailableForUitpasBaseProductPrice.value[0]?.id ?? null;
        }).catch((e) => {
            Toast.fromError(e).show();
        });
    },
});

const productPricesAvailableForUitpasBaseProductPrice = computed(() => {
    if (patchedProduct.value.prices.some(p => p.uitpasBaseProductPriceId === patchedProductPrice.value.id)) {
        // This price is already a base price for another uitpas social tariff, so it cannot be a UiTPAS social tariff.
        return [];
    }
    return patchedProduct.value.prices.filter(p => (p.uitpasBaseProductPriceId === null && p.id !== patchedProductPrice.value.id && !p.allowCustomPrice));
});

</script>
<style lang="scss">
    .input-wrapper {
    position: relative;
    display: inline-block;
    width: 100%;
    }

    .input.with-spinner {
    padding-right: 2.5em; /* space for the spinner */
    }

    .spinner-inside-input {
    position: absolute;
    right: 0.75em;
    top: 50%;
    transform: translateY(-50%);
    pointer-events: none; /* let clicks go through to the input */
    }
</style>
