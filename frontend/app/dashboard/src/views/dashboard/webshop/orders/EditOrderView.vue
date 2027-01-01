<template>
    <SaveView v-if="visible" :title="title" class="edit-order-view" :disabled="!isChanged" :loading="saving" data-testid="edit-order-view" @save="save">
        <h1>
            {{ title }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />

        <template v-if="mode === 'comments'">
            <STInputBox error-fields="data.comments" :error-box="errors.errorBox" class="max">
                <textarea v-model="comments" class="input large" autocomplete="off" :placeholder="$t(`%Ux`)" />
            </STInputBox>
        </template>
        <template v-else>
            <hr>
            <h2>{{ cartTitle }}</h2>

            <p v-for="code of patchedOrder.data.discountCodes" :key="code.id" class="discount-box icon label">
                <span>{{ $t('%1MX') }} <span class="style-discount-code">{{ code.code }}</span></span>

                <button class="button icon trash" type="button" @click="deleteCode(code)" />
            </p>

            <STCard>
                <STList v-if="webshopFull && patchedOrder.data.cart.items.length > 0">
                    <CartItemRow v-for="cartItem of patchedOrder.data.cart.items" :key="cartItem.id" :cart-item="cartItem" :cart="patchedOrder.data.cart" :webshop="webshopFull" :editable="true" :admin="true" @edit="editCartItem(cartItem)" @delete="deleteItem(cartItem)" @amount="setCartItemAmount(cartItem, $event)" />
                </STList>

                <STEmptyState v-else :icon="emptyCartIcon" :title="$t('%ZzV')" :description="$t('%Zzw')">
                    <template #actions>
                        <STButton variant="text" icon="add" data-testid="add-product-button" @click="addProduct">
                            {{ $t('%1IY') }}
                        </STButton>
                    </template>
                </STEmptyState>
            </STCard>

            <p v-if="webshopFull && webshopFull.orderMode !== WebshopOrderMode.Single && patchedOrder.data.cart.items.length > 0" class="style-button-bar">
                <button class="button text" type="button" data-testid="add-product-button" @click="addProduct">
                    <span class="icon add" />
                    <span>{{ $t('%1IY') }}</span>
                </button>
            </p>
            <AddDiscountCodeBox v-if="webshop.meta.allowDiscountCodeEntry" :apply-code="applyCode" />

            <template v-if="checkoutMethods.length > 1">
                <hr>
                <h2>{{ $t('%xE') }}</h2>

                <STList>
                    <STListItem v-for="checkoutMethod in checkoutMethods" :key="checkoutMethod.id" :selectable="true" element-name="label" class="right-stack left-center">
                        <template #left>
                            <Radio v-model="selectedMethod" name="choose-checkout-method" :value="checkoutMethod" />
                        </template>
                        <h2 class="style-title-list">
                            {{ getTypeName(checkoutMethod.type) }}: {{ checkoutMethod.name }}
                        </h2>
                        <p class="style-description-small">
                            {{ checkoutMethod.description.fallback((checkoutMethod as any).address?.toString() ?? '') }}
                        </p>
                        <p v-if="checkoutMethod.timeSlots.timeSlots.length === 1" class="style-description-small">
                            {{ capitalizeFirstLetter(formatDate(checkoutMethod.timeSlots.timeSlots[0].date)) }} {{ $t('%ZpQ') }} {{ formatMinutes(checkoutMethod.timeSlots.timeSlots[0].startTime) }} - {{ formatMinutes(checkoutMethod.timeSlots.timeSlots[0].endTime) }}
                        </p>

                        <template v-if="checkoutMethod.timeSlots.timeSlots.length === 1 && checkoutMethod.timeSlots.timeSlots[0].listedRemainingStock !== null" #right>
                            <span v-if="checkoutMethod.timeSlots.timeSlots[0].listedRemainingStock === 0" class="style-tag error">{{ $t('%Um') }}</span>
                            <span v-else class="style-tag">{{ $t('%Un') }} {{ checkoutMethod.timeSlots.timeSlots[0].listedRemainingStock }} {{ checkoutMethod.timeSlots.timeSlots[0].remainingPersons !== null ? (checkoutMethod.timeSlots.timeSlots[0].listedRemainingStock === 1 ? $t('%12P') : $t('%12R')) : (checkoutMethod.timeSlots.timeSlots[0].listedRemainingStock === 1 ? $t('%12Y') : $t('%UL')) }}</span>
                        </template>
                    </STListItem>
                </STList>
            </template>

            <template v-if="selectedMethod && timeSlots.length > 0">
                <hr>
                <h2 v-if="selectedMethod.type === 'Takeout'">
                    {{ $t('%Uo') }}
                </h2>
                <h2 v-else-if="selectedMethod.type === 'Delivery'">
                    {{ $t('%Up') }}
                </h2>
                <h2 v-else-if="selectedMethod.type === 'OnSite'">
                    {{ $t('%1GD') }}
                </h2>

                <p v-if="selectedMethod.type === 'Takeout'">
                    {{ $t('%Uq') }}: {{ selectedMethod.name.length ? selectedMethod.name + ',' : '' }} {{ (selectedMethod as WebshopTakeoutMethod).address }}
                </p>

                <p v-if="selectedMethod.type === 'OnSite'">
                    {{ $t('%8a') }}: {{ selectedMethod.name.length ? selectedMethod.name + ',' : '' }} {{ (selectedMethod as WebshopOnSiteMethod).address }}
                </p>

                <STList>
                    <STListItem v-for="(slot, index) in timeSlots" :key="index" :selectable="true" element-name="label" class="right-stack left-center">
                        <template #left>
                            <Radio v-model="selectedSlot" name="choose-time-slot" :value="slot" />
                        </template>

                        <h2 class="style-title-list">
                            {{ formatDateWithDay(slot.date) }}
                        </h2>
                        <p class="style-description">
                            {{ $t('%Ur') }} {{ formatMinutes(slot.startTime) }} - {{ formatMinutes(slot.endTime) }}
                        </p>

                        <template v-if="slot.listedRemainingStock !== null" #right>
                            <span v-if="slot.listedRemainingStock === 0" class="style-tag error">{{ $t('%Um') }}</span>
                            <span v-else class="style-tag">{{ $t('%Un') }} {{ slot.listedRemainingStock }} {{ slot.remainingPersons !== null ? (slot.listedRemainingStock === 1 ? $t('%12P') : $t('%12R')) : (slot.listedRemainingStock === 1 ? $t('%12Y') : $t('%UL')) }}</span>
                        </template>
                    </STListItem>
                </STList>
            </template>

            <template v-if="selectedMethod && selectedMethod.type === 'Delivery'">
                <hr>
                <h2>{{ $t('%Us') }}</h2>
                <div v-if="deliveryMethod && deliveryMethod.price.minimumPrice !== null && deliveryMethod.price.hasReducedPrice && deliveryMethod.price.discountPrice !== patchedOrder.data.deliveryPrice" class="info-box">
                    {{ $t('%Ut', {min: formatPrice(deliveryMethod.price.minimumPrice), price: formatPrice(deliveryMethod.price.discountPrice)}) }}
                </div>

                <p v-if="patchedOrder.data.deliveryPrice === 0" class="success-box">
                    {{ $t('%Uu') }}
                    <template v-if="deliveryMethod && deliveryMethod.price.minimumPrice !== null && deliveryMethod.price.price !== 0">
                        {{ $t('%Uv', {min: formatPrice(deliveryMethod.price.minimumPrice)}) }}
                    </template>
                </p>
                <p v-else class="info-box">
                    {{ $t('%Uw', {price: formatPrice(patchedOrder.data.deliveryPrice)}) }}
                    <template v-if="deliveryMethod && deliveryMethod.price.minimumPrice !== null && deliveryMethod.price.discountPrice === patchedOrder.data.deliveryPrice">
                        {{ $t('%Uv', {min: formatPrice(deliveryMethod.price.minimumPrice)}) }}
                    </template>
                </p>

                <AddressInput v-model="address" :required="true" :validator="errors.validator" :validate-server="server" :title="$t(`%V0`)" />
            </template>

            <hr>
            <h2>{{ $t('%Ul') }}</h2>

            <template v-if="contactPersonCandidates.length > 0">
                <p class="style-description-block">
                    {{ $t('%Zz2') }}
                </p>
                <STList class="customer-selection-list" data-testid="main-customer-list">
                    <template v-for="option of contactPersonOptions" :key="option.id">
                        <STListItem :selectable="true" element-name="label" class="left-center" :class="{ 'no-border': option.selected && asksCustomerDetails }">
                            <template #left>
                                <Radio :model-value="selectedContactItemId" :value="option.id" name="main-customer" @update:model-value="option.select" />
                            </template>
                            <h3 class="style-title-list">
                                {{ option.title }}
                            </h3>
                            <p v-if="option.description" class="style-description-small">
                                {{ option.description }}
                            </p>
                        </STListItem>
                        <div v-if="option.selected && asksCustomerDetails" class="contact-person-details">
                            <STCard>
                                <CustomerInputs :customer="customerClone" :settings="customerFieldSettings" :error-box="errors.errorBox" :validator="errors.validator" :email-placeholder="emailPlaceholder" :email-description="emailDescription" />
                                <FillRecordCategoryBox v-if="customerRecordCategory" :category="customerRecordCategory" :value="patchedOrder.data" :validator="errors.validator" :all-optional="true" :force-mark-reviewed="true" :hide-title="true" :parent-error-box="errors.errorBox" @patch="addRecordAnswersPatch" />
                                <FieldBox v-for="field in fields" :key="field.id" :with-title="false" :field="field" :answers="answersClone" :error-box="errors.errorBox" />
                            </STCard>
                        </div>
                    </template>
                </STList>
            </template>

            <template v-else>
                <CustomerInputs :customer="customerClone" :settings="customerFieldSettings" :error-box="errors.errorBox" :validator="errors.validator" :email-placeholder="emailPlaceholder" :email-description="emailDescription" />
                <FillRecordCategoryBox v-if="customerRecordCategory" :category="customerRecordCategory" :value="patchedOrder.data" :validator="errors.validator" :all-optional="true" :force-mark-reviewed="true" :hide-title="true" :parent-error-box="errors.errorBox" @patch="addRecordAnswersPatch" />
                <FieldBox v-for="field in fields" :key="field.id" :with-title="false" :field="field" :answers="answersClone" :error-box="errors.errorBox" />
            </template>

            <div v-for="category in recordCategories.filter(c => c.isEnabled(patchedOrder.data))" :key="category.id" class="container">
                <hr>
                <FillRecordCategoryBox :category="category" :value="patchedOrder.data" :validator="errors.validator" :level="2" :all-optional="true" :force-mark-reviewed="true" @patch="addRecordAnswersPatch" />
            </div>

            <hr>
            <PriceBreakdownBox :price-breakdown="patchedOrder.data.priceBreakown" />

            <template v-if="isNew">
                <hr>
                <h2>{{ $t('%M7') }}</h2>

                <PaymentSelectionList v-model="paymentMethod" :payment-configuration="paymentConfiguration" :country="organization!.address.country" :context="paymentContext" :amount="patchedOrder.data.totalPrice" />
            </template>
        </template>
    </SaveView>
</template>
<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray, patchContainsChanges } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, NavigationController, useDismiss, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import AddressInput from '@stamhoofd/components/inputs/AddressInput.vue';
import CustomerInputs from '@stamhoofd/components/views/CustomerInputs.vue';
import Radio from '@stamhoofd/components/inputs/Radio.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STCard from '@stamhoofd/components/layout/STCard.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STEmptyState from '@stamhoofd/ui/feedback/STEmptyState.vue';
import FillRecordCategoryBox from '@stamhoofd/components/records/components/FillRecordCategoryBox.vue';
import CartItemRow from '@stamhoofd/components/views/CartItemRow.vue';
import AddDiscountCodeBox from '@stamhoofd/components/views/AddDiscountCodeBox.vue';

import FieldBox from '@stamhoofd/components/views/FieldBox.vue';
import PaymentSelectionList from '@stamhoofd/components/views/PaymentSelectionList.vue';
import PriceBreakdownBox from '@stamhoofd/components/views/PriceBreakdownBox.vue';
import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { NetworkManager } from '@stamhoofd/networking/NetworkManager';
import { DiscountCode } from '@stamhoofd/structures';
import type { Address, CartItem, CheckoutMethod, PatchAnswers, ValidatedAddress, WebshopOnSiteMethod, WebshopTakeoutMethod } from '@stamhoofd/structures';
import { CheckoutMethodType, Customer, Gender, OrderData, PaymentConfiguration, PaymentMethod, PrivateOrder, RecordCategory, Version, WebshopOrderMode, WebshopTicketType, WebshopTimeSlot } from '@stamhoofd/structures';
import { CustomerFieldRequirement } from '@stamhoofd/structures/webshops/CustomerFieldRequirement.js';
import { customerFieldKeys } from '@stamhoofd/structures/webshops/CustomerSettings.js';

import { computed, nextTick, onMounted, ref, watch } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import { useOrderPopupAccess } from './useOrderAccess';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';

const props = withDefaults(defineProps<{
    initialOrder?: PrivateOrder | null;
    webshopManager: WebshopManager;
    orderSignal?: AbortSignal;
    mode?: string;
}>(), {
    initialOrder: null,
    mode: '',
});

const signal = props.orderSignal ?? props.webshopManager.syncSignal;
const access = props.orderSignal ? useOrderPopupAccess(props.webshopManager, signal) : undefined;
const visible = access?.visible ?? ref(true);
const organization = useOrganization();
const order = props.initialOrder ?? PrivateOrder.create({ webshopId: props.webshopManager.preview.id, id: '', payment: null });
const { patch: patchOrder, addPatch } = usePatch(order);
const present = usePresent();
const dismiss = useDismiss();

const answersClone = ref(order.data.fieldAnswers.map(a => a.clone()));
// CustomerInputs edits a Customer instance, so keep a clone and merge it into the patch
const customerClone = ref(order.data.customer.clone());

// The order without the customer edits: the contact person's cart item and the fields it collected come from here
const orderWithoutCustomer = computed(() => order.patch(patchOrder.value));

// The details collected on the contact person's cart item are not edited here: they always follow that cart item
const customer = computed(() => {
    const data = orderWithoutCustomer.value.data;
    const item = data.customerCartItem;
    const merged = customerClone.value.clone();
    if (item) {
        merged.copyFields(item.customer!, data.customerFieldsFromCartItem);
    }
    return merged;
});

const finalPatch = computed(() => {
    // The contact person's cart item was removed: keep their details as they are, so the admin can edit them
    const data = orderWithoutCustomer.value.data;
    const lostContactPerson = data.customerCartItemId !== null && data.customerCartItem === null;

    return patchOrder.value.patch(PrivateOrder.patch({
        data: OrderData.patch({
            fieldAnswers: answersClone.value,
            customer: customer.value,
            ...(lostContactPerson ? { customerCartItemId: null } : {}),
        }),
    }));
});

const patchedOrder = computed(() => {
    return order.patch(finalPatch.value);
});

watch(patchedOrder, (p) => {
    if (props.webshopManager.webshop) {
        p.data.update(props.webshopManager.webshop);
    }
});

const isChanged = computed(() => patchContainsChanges(finalPatch.value, order, { version: Version }));

const errors = useErrors();
const saving = ref(false);
const isNew = props.initialOrder === null;
const context = useContext();

onMounted(() => {
    if (isNew && checkoutMethods.value.length > 0) {
        // Force selection of method
        selectedMethod.value = checkoutMethods.value[0];
    }
});

function deleteCode(code: DiscountCode) {
    const patchedData = OrderData.patch({});
    patchedData.discountCodes.addDelete(code.id);

    addPatch({ data: patchedData });
}
async function applyCode(code: string) {
    const existingDiscountCode = order.data.discountCodes.find(d => d.code === code && d.maximumUsage === 1);
    if (existingDiscountCode) {
        const patchedData = OrderData.patch({});
        patchedData.discountCodes.addPut(existingDiscountCode);

        addPatch({ data: patchedData });

        new Toast($t('%Xd'), 'success primary').setHide(10 * 1000).show();

        return true;
    }

    const response = await context.value.optionalAuthenticatedServer.request({
        method: 'POST',
        path: '/webshop/' + webshop.id + '/discount-codes',
        body: [code],
        decoder: new ArrayDecoder(DiscountCode as Decoder<DiscountCode>),
    });

    if (response.data.length > 0) {
        const patchedData = OrderData.patch({});
        patchedData.discountCodes.addPut(response.data[0]);

        addPatch({ data: patchedData });

        new Toast($t('%Xd'), 'success primary').setHide(10 * 1000).show();
        return true;
    } else {
        new Toast($t('%Xe') + ' ' + code, 'red error').setHide(10 * 1000).show();
        return false;
    }
}

// The questions of the contact person are shown with the customer details, as if they were built-in fields
const recordCategories = computed(() => {
    return RecordCategory.flattenCategories(
        webshop.meta.recordCategories,
        patchedOrder.value.data,
    );
});

const customerRecordCategory = computed(() => {
    const category = webshop.meta.customerSettings.recordCategory;
    return category?.isEnabled(patchedOrder.value.data) ? category : null;
});

// Fields that already have a value stay visible even when the webshop no longer asks for them
const hasValue = {
    phone: !!order.data.customer.phone,
    birthDay: !!order.data.customer.birthDay,
    gender: order.data.customer.gender !== Gender.Other,
    address: !!order.data.customer.address,
};

/**
 * Admins are never forced to fill in a field, but they do see everything the webshop asks or already stored.
 * Details copied from the contact person's cart item are not shown: they are edited on that item.
 */
const customerFieldSettings = computed(() => {
    const settings = webshop.meta.customerSettings;
    const forAdmin = (key: 'phone' | 'birthDay' | 'gender' | 'address') => {
        if (settings[key] === CustomerFieldRequirement.Disabled && !hasValue[key]) {
            return CustomerFieldRequirement.Disabled;
        }
        return CustomerFieldRequirement.Optional;
    };

    const patched = settings.patch({
        phone: forAdmin('phone'),
        birthDay: forAdmin('birthDay'),
        gender: forAdmin('gender'),
        // A delivery address is edited in its own input below
        address: selectedMethod.value?.type === CheckoutMethodType.Delivery ? CustomerFieldRequirement.Disabled : forAdmin('address'),
    });
    for (const key of patchedOrder.value.data.customerFieldsFromCartItem) {
        patched[key] = CustomerFieldRequirement.Disabled;
    }
    return patched;
});

// Without a cart, name what is ordered: a ticket, a registration or an article
const orderMode = computed(() => webshopFull?.orderMode ?? webshop.meta.orderMode);
const cartTitle = computed(() => {
    if (orderMode.value === WebshopOrderMode.Cart) {
        return $t('%1DQ');
    }
    const plural = orderMode.value === WebshopOrderMode.Bulk;
    if (webshop.meta.isTicketBased) {
        return plural ? $t('%1AU') : $t('%2K');
    }
    if (webshop.meta.isRegistrations) {
        return plural ? $t('%1EI') : $t('%lc');
    }
    return plural ? $t('%Rv') : $t('%Sc');
});
const emptyCartIcon = computed(() => {
    if (webshop.meta.isTicketBased) {
        return 'ticket';
    }
    if (webshop.meta.isRegistrations) {
        return 'user';
    }
    return 'basket';
});

const contactPersonCandidates = computed(() => patchedOrder.value.data.contactPersonCandidates);
const selectedContactItemId = computed(() => patchedOrder.value.data.customerCartItem?.id ?? '');

// The participants and 'someone else', so the details can be shown right below the chosen one
const contactPersonOptions = computed(() => [
    ...contactPersonCandidates.value.map(item => ({
        id: item.id,
        title: item.customer!.name,
        description: item.product.name.toString(),
        selected: selectedContactItemId.value === item.id,
        select: () => selectContactPerson(item),
    })),
    {
        id: '',
        title: $t('%a0G'),
        description: '',
        selected: selectedContactItemId.value === '',
        select: () => selectContactPerson(null),
    },
]);

// Nothing left to fill in when the chosen participant already provided everything
const asksCustomerDetails = computed(() => customerFieldKeys.some(key => customerFieldSettings.value[key] !== CustomerFieldRequirement.Disabled) || !!customerRecordCategory.value || fields.length > 0);

// Like in the webshop: the first adult participant is the contact person until someone was chosen or filled in
function selectDefaultContactPerson(data: OrderData) {
    if (data.customerCartItemId !== null || customerClone.value.hasValue('name') || customerClone.value.hasValue('email')) {
        return;
    }
    data.customerCartItemId = data.defaultContactPerson?.id ?? null;
}

// Like Checkout.setContactPerson: only clear what came from the previous contact person, details entered for the order itself stay
function selectContactPerson(item: CartItem | null) {
    const cleared = customerClone.value.clone();
    cleared.copyFields(Customer.create({}), orderWithoutCustomer.value.data.customerFieldsFromCartItem);
    customerClone.value = cleared;
    addPatch({ data: OrderData.patch({ customerCartItemId: item?.id ?? null }) });
}

const emailPlaceholder = computed(() => {
    if (webshop.meta.ticketType !== WebshopTicketType.None) {
        return $t('%Zpr');
    }
    return $t('%Zpf');
});

const emailDescription = computed(() => {
    if (webshop.meta.ticketType !== WebshopTicketType.None) {
        return $t('%Zpd');
    }
    return null;
});

const title = computed(() => {
    if (props.mode === 'comments') {
        return order.data.comments ? $t('%ZoU') : $t('%aI2');
    }
    if (isNew) {
        return $t('%ZoC');
    }
    return $t('%Zoi');
});

const webshop = props.webshopManager.preview;
const webshopFull = props.webshopManager.webshop;
const fields = webshop.meta.customFields;
const deliveryMethod = computed(() => patchedOrder.value.data.deliveryMethod);
const paymentConfiguration = PaymentConfiguration.create({
    ...webshop.meta.paymentConfiguration,
    paymentMethods: [PaymentMethod.Transfer, PaymentMethod.PointOfSale],
});

const server = NetworkManager.server;

const address = computed({
    get: () => patchedOrder.value.data.address,
    set: (address: Address | ValidatedAddress | null) => {
        addPatch({
            data: OrderData.patch({
                // Not validated yet while typing: AddressInput replaces it with a ValidatedAddress before saving
                address: address as ValidatedAddress | null,
            }),
        });
    },
});

const comments = computed({
    get: () => patchedOrder.value.data.comments,
    set: (comments: string) => {
        addPatch({
            data: OrderData.patch({
                comments,
            }),
        });
    },
});

function addRecordAnswersPatch(patch: PatchAnswers) {
    console.log('Add patch', patch);
    addPatch({
        data: OrderData.patch({
            recordAnswers: patch,
        }),
    });
}

const checkoutMethods = computed(() => webshop.meta.checkoutMethods);

const selectedMethod = computed({
    get: () => {
        if (patchedOrder.value.data.checkoutMethod) {
            const search = patchedOrder.value.data.checkoutMethod.id;
            const f = webshop.meta.checkoutMethods.find(c => c.id === search);
            if (f) {
                return f;
            }
        }

        // Don't return a default here: otherwise you are not able to save
        return null;
    },
    set: (checkoutMethod: CheckoutMethod | null) => {
        addPatch({
            data: OrderData.patch({
                checkoutMethod,
            }),
        });

        // Force update timeslot
        const temporaryVariable = selectedSlot.value;
        selectedSlot.value = temporaryVariable ?? timeSlots.value[0] ?? null;

        if (!checkoutMethod || checkoutMethod.type !== CheckoutMethodType.Delivery) {
            address.value = null;
        }
    },
});

const paymentMethod = computed({
    get: () => patchedOrder.value.data.paymentMethod,
    set: (paymentMethod: PaymentMethod | null) => {
        addPatch({
            data: OrderData.patch({
                // Null when no payment method is available: the backend doesn't accept that, so the order can't be saved without a method
                paymentMethod: paymentMethod as PaymentMethod,
            }),
        });
    },
});

const paymentContext = computed(() => patchedOrder.value.data.paymentContext);

function getTypeName(type: CheckoutMethodType) {
    switch (type) {
        case CheckoutMethodType.Takeout: return $t('%xG');
        case CheckoutMethodType.Delivery: return $t('%VX');
        case CheckoutMethodType.OnSite: return $t('%ZpJ');
    }
}

const timeSlots = computed(() => selectedMethod.value?.timeSlots.timeSlots.slice().sort(WebshopTimeSlot.sort) ?? []);

const selectedSlot = computed({
    get: () => {
        if (patchedOrder.value.data.timeSlot) {
            const search = patchedOrder.value.data.timeSlot;
            const f = timeSlots.value.find(c => c.id === search.id);
            if (f) {
                return f;
            }

            const f2 = timeSlots.value.find(c => c.toString() === search.toString());
            if (f2) {
                return f2;
            }
        }
        return null;
    },
    set: (timeSlot: WebshopTimeSlot | null) => {
        addPatch({
            data: OrderData.patch({
                timeSlot,
            }),
        });
    },
});

let didWarnTotalChange = false;

function warnTotalChange() {
    didWarnTotalChange = true;
    new Toast($t('%ZpH'), 'warning yellow').setHide(10 * 1000).show();
}

// Other
async function save() {
    if (saving.value || signal.aborted || !visible.value) {
        return;
    }

    try {
        const isValid = await errors.validator.validate();
        if (!isValid) {
            return;
        }

        await nextTick();

        const orderData = patchedOrder.value.data;
        // The administrator only knows about the changes to the total they were warned about
        const knownTotal = didWarnTotalChange ? orderData.totalPrice : order.data.totalPrice;
        orderData.validate(props.webshopManager.webshop!, organization.value!.meta, I18nController.i18n, true);

        saving.value = true;

        const patch = finalPatch.value;
        patch.id = order.id;

        const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();

        if (isNew) {
            patches.addPut(patchedOrder.value);
        } else {
            patches.addPatch(patch);
        }

        if (signal.aborted || (access && !await access.checkAccess())) {
            saving.value = false;
            return;
        }

        let refreshFailed = false;
        const orders = await props.webshopManager.orders.putPatches(patches, () => {
            refreshFailed = true;
        });

        if (signal.aborted || !visible.value) {
            return;
        }
        // A stock refresh failure must not invite a second submission of a saved order.
        await props.webshopManager.loadWebshop(false).catch(reportCaughtException('browser.dashboard.edit_order_view'));

        if (signal.aborted || !visible.value) {
            return;
        }
        saving.value = false;
        if (refreshFailed) {
            new Toast($t('%aKz'), 'warning yellow').setHide(10000).show();
        } else {
            new Toast($t('%54'), 'success').setHide(1000).show();
        }

        // Move all data to original order
        for (const receivedOrder of orders) {
            if (receivedOrder.id === order.id) {
                if (!isNew && receivedOrder.data.totalPrice !== knownTotal) {
                    warnTotalChange();
                }
                order.deepSet(receivedOrder);
            }
        }
        patchOrder.value = PrivateOrder.patch({});
        answersClone.value = order.data.fieldAnswers.map(f => f.clone());
        dismiss({ force: true }).catch(reportCaughtException('browser.navigation.dismiss'));
    } catch (e) {
        saving.value = false;
        if (!signal.aborted && visible.value) {
            errors.errorBox = new ErrorBox(e);
        }
    }
}

async function addProduct() {
    const clone = patchedOrder.value.data.clone();

    const w = await props.webshopManager.loadWebshopIfNeeded();

    present(new ComponentWithProperties(NavigationController, {
        root: AsyncComponent(() => import('./AddItemView.vue'), {
            checkout: clone,
            webshop: w,
            saveHandler: (cartItem: CartItem, oldItem: CartItem | null, component: any) => {
                component.dismiss({ force: true });

                if (oldItem) {
                    clone.cart.replaceItem(oldItem, cartItem);
                } else {
                    clone.cart.addItem(cartItem);
                }
                selectDefaultContactPerson(clone);

                if (!isNew && clone.totalPrice !== patchedOrder.value.data.totalPrice) {
                    warnTotalChange();
                }

                patchOrder.value = patchOrder.value.patch({ data: clone });
            },
        }),
    }).setDisplayStyle('sheet')).catch(reportCaughtException('browser.navigation.present'));
}

async function editCartItem(cartItem: CartItem) {
    const clone = patchedOrder.value.data.clone();
    const w = await props.webshopManager.loadWebshopIfNeeded();

    const newCartItem = cartItem.clone();

    // First refresh the item
    try {
        newCartItem.refresh(w);
    } catch (e) {
        Toast.fromError(e).show();
    }

    present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('@stamhoofd/components/views/CartItemView.vue'), {
                    admin: true,
                    cartItem: newCartItem,
                    oldItem: cartItem,
                    checkout: clone,
                    webshop: w,
                    saveHandler: (cartItem: CartItem, oldItem: CartItem | null, component: any) => {
                        component.dismiss({ force: true });

                        if (oldItem) {
                            clone.cart.replaceItem(oldItem, cartItem);
                        } else {
                            clone.cart.addItem(cartItem);
                        }

                        if (clone.totalPrice !== patchedOrder.value.data.totalPrice) {
                            warnTotalChange();
                        }

                        patchOrder.value = patchOrder.value.patch({
                            data: clone,
                        });
                    },
                }),
            }),
        ],
        modalDisplayStyle: 'sheet',
    }).catch(reportCaughtException('browser.navigation.present'));
}

async function deleteItem(cartItem: CartItem) {
    if (!await CenteredMessage.confirm({
        title: cartItem.product.name.length ? $t('%Zn2', { name: cartItem.product.name }) : $t('Dit verwijderen?'),
        confirmText: $t('%55'),
        description: $t('%ZoM'),
        availabilityDelay: 2_000,
    })) {
        return;
    }
    const clone = patchedOrder.value.data.cart.clone();
    clone.removeItem(cartItem);

    if (clone.price !== patchedOrder.value.data.cart.price) {
        warnTotalChange();
    }

    addPatch({
        data: OrderData.patch({
            cart: clone,
        }),
    });
}

function setCartItemAmount(cartItem: CartItem, amount: number) {
    const clone = patchedOrder.value.data.cart.clone();
    const found = clone.items.find(i => i.id === cartItem.id);
    if (found) {
        found.amount = amount;

        addPatch({
            data: OrderData.patch({
                cart: clone,
            }),
        });
    }
}

async function shouldNavigateAway() {
    if (!isChanged.value) {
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

<style lang="scss" scoped>
// Lines up with the text of the list items, after the radio button
.contact-person-details {
    padding: 0 var(--st-horizontal-padding, 15px) 15px calc(var(--st-horizontal-padding, 15px) + 33px);
}
</style>
