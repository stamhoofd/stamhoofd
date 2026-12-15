<template>
    <SaveView :title="isNew ? $t(`%SL`) : $t(`%u5`)" :disabled="!hasChanges && !isNew" class="product-edit-view" @save="save">
        <h1 v-if="isNew">
            {{ $t('%SL') }}
        </h1>
        <h1 v-else>
            {{ $t('%u5') }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />
        <ProductsSelectorBox :product-selector="productSelector" :webshop="webshop" :validator="errors.validator" @patch="patchProductSelector" />

        <hr>
        <h2>{{ $t('%176') }}</h2>
        <p v-if="discounts.length > 1">
            {{ $t("%SW") }}
        </p>

        <div v-for="(d, index) in discounts" :key="d.id">
            <STInputBox :title="discounts.length === 1 ? $t(`%176`) : $t(`%SY`) + ' '+(index+1)+$t(`%SZ`) + ((repeatBehaviour === 'RepeatLast' && index === discounts.length - 1) ? ' ' + $t(`%Sa`) : '')" :error-box="errors.errorBox" class="max">
                <template v-if="discounts.length > 1" #right>
                    <button class="button icon trash gray" type="button" @click="removeDiscount(d)" />
                </template>

                <div class="split-inputs">
                    <div>
                        <PriceInput v-if="getDiscountType(d) === 'discountPerPiece'" :model-value="getDiscountDiscountPerPiece(d)" :min="0" :required="true" @update:model-value="setDiscountDiscountPerPiece(d, $event)" />
                        <PermyriadInput v-else :model-value="getDiscountPercentageDiscount(d)" :required="true" @update:model-value="setDiscountPercentageDiscount(d, $event)" />
                    </div>
                    <div>
                        <Dropdown :model-value="getDiscountType(d)" @update:model-value="setDiscountType(d, $event)">
                            <option value="percentageDiscount">
                                {{ $t('%2I') }}
                            </option>
                            <option value="discountPerPiece">
                                {{ $t('%1JL') }}
                            </option>
                        </Dropdown>
                    </div>
                </div>
            </STInputBox>
        </div>

        <p>
            <button class="button text" type="button" @click="addDiscount">
                <span class="icon add" />
                <span v-if="discounts.length === 1">{{ $t('%SM') }}</span>
                <span v-else>{{ $t('%SN') }}</span>
            </button>
        </p>

        <hr>
        <h2>{{ $t('%SO') }}</h2>

        <STList>
            <STListItem :selectable="true" element-name="label" class="left-center">
                <template #left>
                    <Radio v-model="repeatBehaviour" value="Once" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%SP') }}
                </h3>
                <p class="style-description">
                    {{ $t('%SQ') }}
                </p>
            </STListItem>
            <STListItem :selectable="true" element-name="label" class="left-center">
                <template #left>
                    <Radio v-model="repeatBehaviour" value="RepeatLast" />
                </template>
                <h3 v-if="discounts.length > 1 || repeatBehaviour === 'RepeatPattern'" class="style-title-list">
                    {{ $t('%SR') }}
                </h3>
                <h3 v-else>
                    {{ $t('%SO') }}
                </h3>
                <p class="style-description">
                    {{ $t('%SS') }}
                </p>
            </STListItem>

            <STListItem v-if="discounts.length > 1 || repeatBehaviour === 'RepeatPattern'" :selectable="true" element-name="label" class="left-center">
                <template #left>
                    <Radio v-model="repeatBehaviour" value="RepeatPattern" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%ST') }}
                </h3>
                <p class="style-description">
                    {{ $t('%SU') }}
                </p>
            </STListItem>
        </STList>

        <hr>
        <h2>{{ $t('%SV') }}</h2>
        <p>{{ $t("%SX") }}</p>

        <STInputBox error-fields="cartLabel" :error-box="errors.errorBox" :title="$t(`%2R`)">
            <input v-model="cartLabel" class="input" type="text" autocomplete="off" :placeholder="$t(`%14p`)">
        </STInputBox>

        <hr>
        <h2>{{ $t('%1EP') }}</h2>
        <p>{{ $t('%1EQ') }}</p>

        <Checkbox v-model="allowMultipleDiscountsToSameItem">
            {{ $t('%1ER') }}
        </Checkbox>

        <div v-if="!isNew" class="container">
            <hr>
            <h2>
                {{ $t('%SJ') }}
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
import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { usePop } from '@stamhoofd/browser-navigation';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import Dropdown from '@stamhoofd/components/inputs/Dropdown.vue';
import PermyriadInput from '@stamhoofd/components/inputs/PermyriadInput.vue';
import PriceInput from '@stamhoofd/components/inputs/PriceInput.vue';
import Radio from '@stamhoofd/components/inputs/Radio.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import type { PrivateWebshop, ProductDiscountRepeatBehaviour, ProductsSelector } from '@stamhoofd/structures';
import { ProductDiscount, ProductDiscountSettings } from '@stamhoofd/structures';

import { computed, ref } from 'vue';
import ProductsSelectorBox from './ProductsSelectorBox.vue';

const props = defineProps<{
    productDiscount: ProductDiscountSettings;
    isNew: boolean;
    webshop: PrivateWebshop;
    // If we can immediately save this product, then you can create a save handler and pass along the changes.
    saveHandler: (patch: PatchableArrayAutoEncoder<ProductDiscountSettings>) => void;
}>();
const errors = useErrors();
const pop = usePop();

const { patch: patchProductDiscount, patched: patchedProductDiscount, addPatch, hasChanges } = usePatch(props.productDiscount);

const cachedDiscountType = ref<Map<string, 'percentageDiscount' | 'discountPerPiece'>>(new Map());
const productSelector = computed(() => patchedProductDiscount.value.product);

function patchProductSelector(patch: AutoEncoderPatchType<ProductsSelector>) {
    addPatch(ProductDiscountSettings.patch({
        product: patch,
    }));
}

const discounts = computed(() => patchedProductDiscount.value.discounts as unknown as ProductDiscount[]);

const repeatBehaviour = computed({
    get: () => patchedProductDiscount.value.repeatBehaviour,
    set: (repeatBehaviour: ProductDiscountRepeatBehaviour | undefined) => {
        addPatch(ProductDiscountSettings.patch({
            repeatBehaviour,
        }));
    } });

const cartLabel = computed({
    get: () => patchedProductDiscount.value.cartLabel ?? '',
    set: (cartLabel: string) => {
        addPatch(ProductDiscountSettings.patch({
            cartLabel: cartLabel || null,
        }));
    },
});

const allowMultipleDiscountsToSameItem = computed({
    get: () => patchedProductDiscount.value.allowMultipleDiscountsToSameItem,
    set: (allow: boolean) => {
        addPatch(ProductDiscountSettings.patch({
            allowMultipleDiscountsToSameItem: allow,
        }));
    },
});

function getDiscountType(d: ProductDiscount) {
    if (cachedDiscountType.value.has(d.id)) {
        return cachedDiscountType.value.get(d.id);
    }

    if (d.discountPerPiece > 0) {
        return 'discountPerPiece';
    }
    return 'percentageDiscount';
}

function setDiscountType(d: ProductDiscount, type: 'percentageDiscount' | 'discountPerPiece') {
    cachedDiscountType.value.set(d.id, type);

    const p = ProductDiscountSettings.patch({});
    if (type === 'percentageDiscount') {
        p.discounts.addPatch(ProductDiscount.patch({
            id: d.id,
            percentageDiscount: getDiscountDiscountPerPiece(d) / 100,
            discountPerPiece: 0,
        }));
    } else {
        p.discounts.addPatch(ProductDiscount.patch({
            id: d.id,
            percentageDiscount: 0,
            discountPerPiece: getDiscountPercentageDiscount(d) * 100,
        }));
    }
    addPatch(p);
}

function getDiscountDiscountPerPiece(d: ProductDiscount) {
    return d.discountPerPiece;
}

function setDiscountDiscountPerPiece(d: ProductDiscount, discountPerPiece: number) {
    const p = ProductDiscountSettings.patch({});
    p.discounts.addPatch(ProductDiscount.patch({
        id: d.id,
        percentageDiscount: 0,
        discountPerPiece: discountPerPiece,
    }));
    addPatch(p);
}

function getDiscountPercentageDiscount(d: ProductDiscount) {
    return d.percentageDiscount;
}

function setDiscountPercentageDiscount(d: ProductDiscount, percentageDiscount: number) {
    const p = ProductDiscountSettings.patch({});
    p.discounts.addPatch(ProductDiscount.patch({
        id: d.id,
        percentageDiscount,
        discountPerPiece: 0,
    }));
    addPatch(p);
}

function addDiscount() {
    const p = ProductDiscountSettings.patch({});
    p.discounts.addPut(ProductDiscount.create({}));
    addPatch(p);
}

function removeDiscount(discount: ProductDiscount) {
    const p = ProductDiscountSettings.patch({});
    p.discounts.addDelete(discount.id);
    addPatch(p);
}

async function save() {
    const isValid = await errors.validator.validate();
    if (!isValid) {
        return;
    }
    const p: PatchableArrayAutoEncoder<ProductDiscountSettings> = new PatchableArray();
    p.addPatch(patchProductDiscount.value);
    props.saveHandler(p);
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

async function deleteMe() {
    if (!await CenteredMessage.confirm({
        title: $t('%ZnS'),
        confirmText: $t('%CJ'),
        description: $t('%ZmP'),
        availabilityDelay: 2_000,
    })) {
        return;
    }

    const p: PatchableArrayAutoEncoder<ProductDiscountSettings> = new PatchableArray();
    p.addDelete(props.productDiscount.id);
    props.saveHandler(p);
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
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
