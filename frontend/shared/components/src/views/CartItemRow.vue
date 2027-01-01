<template>
    <STListItem class="cart-item-row" :class="{ hoverable: editable }" :selectable="editable" :element-name="editable ? 'div' : 'article'" @click="editItem()">
        <h3>
            <!-- The row is a div, because a button can't contain the stepper and delete button. This button is for
                 keyboards and screen readers: its click bubbles to the row. -->
            <button v-if="editable" class="edit-button" type="button">
                {{ cartItem.product.name }}
            </button>
            <span v-else>{{ cartItem.product.name }}</span>
            <span v-if="editable" class="icon arrow-right-small gray" />
        </h3>
        <p v-if="cartItem.description" class="description" v-text="cartItem.description" />
        <p v-if="participantDetails.length > 0" class="description" data-testid="participant-details" v-text="participantDetails.join('\n')" />

        <slot name="details" />

        <p v-if="labels.length > 0" class="discount-tags">
            <span v-for="discount of labels" :key="discount.id" class="style-tag discount">
                {{ discount.cartLabel }}
            </span>
        </p>

        <footer>
            <template v-if="showPrice">
                <p v-if="!cartItem.getFormattedPriceWithDiscount()" class="price">
                    {{ cartItem.getFormattedPriceWithoutDiscount() }}
                </p>
                <p v-else class="price">
                    <span class="style-discount-old-price">{{ cartItem.getFormattedPriceWithoutDiscount() }}</span>
                    <span class="style-discount-price">{{ cartItem.getFormattedPriceWithDiscount() }}</span>
                </p>
            </template>
            <div class="actions" @click.stop>
                <span v-if="cartItem.formattedAmount && (cartItem.amount !== 1 || (webshop.allowsMultiple(cartItem.product) && cartItem.product.maxPerOrder !== 1 && !cartItem.product.enableCustomer))" class="amount">{{ cartItem.formattedAmount }}</span>
                <StepperInput v-if="editable && !cartItem.cartError && cartItem.customer === null && cartItem.seats.length === 0 && (maximumRemaining === null || maximumRemaining > 1) && cartItem.productPrice.uitpasBaseProductPriceId === null" v-model="amount" :min="1" :max="maximumRemaining" @click.stop />
                <button v-if="editable" class="button icon trash" type="button" :aria-label="$t('%CJ')" @click="deleteItem()" />
            </div>
        </footer>

        <template #right>
            <figure v-if="cartItem.product.images[0]">
                <ImageComponent :image="cartItem.product.images[0]" :auto-height="true" />
            </figure>
        </template>

        <template v-if="cartItem.cartError" #footer>
            <STMessageBox variant="error" size="small">
                {{ cartItem.cartError.getHuman() }}
                <template v-if="editable" #button>
                    <STButton variant="outline" size="small">
                        {{ $t('%fe') }}
                    </STButton>
                </template>
            </STMessageBox>
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import type { Cart, CartItem, Webshop } from '@stamhoofd/structures';
import { Gender, getGenderName, RecordCategory } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';

import StepperInput from '../inputs/StepperInput.vue';
import STListItem from '../layout/STListItem.vue';
import ImageComponent from './ImageComponent.vue';

const props = withDefaults(defineProps<{
    cart: Cart;
    webshop: Webshop;
    admin?: boolean;
    cartItem: CartItem;
    editable?: boolean;
}>(), {
    admin: false,
    editable: false,
});

defineSlots<{
    /** More lines below the description */
    details?(): any;
}>();

const emit = defineEmits<{
    edit: [];
    amount: [amount: number];
    delete: [];
}>();

function editItem() {
    if (!props.editable) {
        return;
    }
    emit('edit');
}

const amount = computed({
    get: () => props.cartItem.amount,
    set: (amount: number) => {
        if (props.editable) {
            emit('amount', amount);
        }
    },
});

function deleteItem() {
    if (!props.editable) {
        return;
    }
    emit('delete');
}

const labels = computed(() => props.cartItem.discounts.filter(d => d.cartLabel.length > 0));

// A webshop where everything is free is about the registration, not about payments: don't show a price of 0
const showPrice = computed(() => !props.webshop.isAllFree || props.cartItem.getPriceWithoutDiscounts() !== 0);

// Everything collected about the participant besides the name (which is part of the description)
const participantDetails = computed(() => {
    const customer = props.cartItem.customer;
    if (!customer) {
        return [];
    }
    const lines = [customer.email, customer.phone, customer.birthDay ? Formatter.date(customer.birthDay, true) : '', customer.gender !== Gender.Other ? getGenderName(customer.gender) : '', customer.address?.toString() ?? ''].filter(line => !!line);
    // Stored answers can come back in any order: follow the order of the questions
    const category = props.cartItem.product.resolvedCustomerSettings.recordCategory;
    const answers = category ? RecordCategory.sortAnswers(props.cartItem.recordAnswers, [category]) : [...props.cartItem.recordAnswers.values()];
    for (const answer of answers) {
        if (!answer.isEmpty) {
            lines.push(answer.descriptionValue);
        }
    }
    return lines;
});

const maximumRemaining = computed(() => props.cartItem.getMaximumRemaining(props.cartItem, props.cart, props.webshop, props.admin));
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.cart-item-row {
    .actions {
        display: flex;
        gap: 15px;
        align-items: center;
    }

    h3 {
        padding-top: 5px;
        @extend %style-title-2;
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
    }

    .edit-button {
        // The row handles the pointer. It hides its hover and pressed background while the pointer is on a button.
        pointer-events: none;

        // Focus ring around the whole row, as wide as its hover background
        &:focus-visible::after {
            content: '';
            position: absolute;
            inset: 0 calc(-1 * var(--added-st-horizontal-padding, 0px));
            @include focus-outline;
            outline-offset: -2px;
            border-radius: $border-radius;
        }
    }

    .description {
        @extend %style-description-small;
        padding-top: 5px;
        white-space: pre-wrap;
    }

    .price {
        font-size: 14px;
        line-height: 1.4;
        font-weight: 600;
        @include color-on-background($color-primary);
    }

    .amount {
        font-size: 14px;
        line-height: 1.4;
        font-weight: 600;
    }

    .discount-tags {
        padding-top: 5px;

        > .style-tag {
            margin-left: 5px;

            &:first-child {
                margin-left: 0;
            }
        }
    }

    footer {
        display: flex;
        justify-content: space-between;
        align-items: center;
    }

    figure {
        width: 70px;

        @media (min-width: 340px) {
            width: 80px;
        }

        @media (min-width: 801px) {
            width: 100px;
        }

        img {
            border-radius: $border-radius;
        }
    }
}

</style>
