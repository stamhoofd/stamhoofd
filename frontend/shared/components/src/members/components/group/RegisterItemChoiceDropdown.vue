<template>
    <div class="register-item-choice-dropdown">
        <STDropdown v-if="choice.type === 'price'" :model-value="item.groupPrice.id" variant="pill" :size="isMobile ? 'medium' : 'small'" :label="$t('%62')" data-testid="register-item-price-choice" @click.stop @update:model-value="setPrice($event).catch(reportCaughtException('browser.components.register_item_choice_dropdown'))">
            <option v-for="price in choice.prices" :key="price.id" :value="price.id" :disabled="isPriceDisabled(price)">
                {{ getPriceLabel(price) }}
            </option>
        </STDropdown>
        <STDropdown v-else :model-value="selectedOptionId" variant="pill" :size="isMobile ? 'medium' : 'small'" :label="choice.menu.name" data-testid="register-item-option-choice" @click.stop @update:model-value="setOption">
            <option v-for="option in choice.options" :key="option.id" :value="option.id" :disabled="isOptionDisabled(option)">
                {{ getOptionLabel(option) }}
            </option>
        </STDropdown>
        <p v-if="priceWarning" class="style-description-small">
            {{ priceWarning }}
        </p>
    </div>
</template>

<script setup lang="ts">
import { reportCaughtException } from '#errors/reportCaughtException';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useContext } from '#hooks/useContext.ts';
import { loadFamilyIfNeeded } from '#members/hooks/useLoadFamily.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import type { GroupOption, GroupPrice, RegisterItem, RegisterItemSingleChoice } from '@stamhoofd/structures';
import { RegisterItemOption } from '@stamhoofd/structures';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import { useIsMobile } from '@stamhoofd/web-environment/WebEnvironment';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';

/**
 * Lets admins change the only choice of a register item (a price or a single choice menu) without opening the register item view.
 */
const props = defineProps<{
    item: RegisterItem;
    choice: RegisterItemSingleChoice;
}>();

const context = useContext();
const owner = useRequestOwner();

// A little higher on small screens, so it is easier to tap
const isMobile = useIsMobile();

const selectedOptionId = computed(() => {
    const choice = props.choice;
    if (choice.type !== 'option') {
        return null;
    }
    return props.item.options.find(o => o.optionMenu.id === choice.menu.id)?.option.id ?? null;
});

// Members can't choose these prices and get an error instead
const priceWarning = computed(() => props.item.checkout.isAdminFromSameOrganization ? props.item.getPriceGroupsError() : null);

function canChooseSoldOut() {
    return props.item.checkout.isAdminFromSameOrganization;
}

function getPriceLabel(price: GroupPrice) {
    const amount = price.price.forMember(props.item.member);
    const name = price.name.toString() || $t('%CL');
    return amount ? `${name} (${Formatter.price(amount)})` : name;
}

function isPriceDisabled(price: GroupPrice) {
    return price.id !== props.item.groupPrice.id && price.isSoldOut(props.item) && !canChooseSoldOut();
}

async function setPrice(id: string) {
    const price = props.choice.type === 'price' ? props.choice.prices.find(p => p.id === id) : null;
    if (!price) {
        return;
    }
    if (price.bundleDiscounts.size > 0) {
        // Bundle discounts depend on the registrations of the whole family
        try {
            await loadFamilyIfNeeded({ member: props.item.member, context: context.value, owner }, { shouldRetry: false });
        } catch (e) {
            // The dropdown goes back to the current price, because the model did not change
            Toast.fromError(e).show();
            return;
        }
    }
    props.item.groupPrice = price;
    afterChange();
}

function getOptionLabel(option: GroupOption) {
    const amount = option.price.forMember(props.item.member);
    const name = option.name || $t('%CL');
    return amount ? `${name} (${Formatter.price(amount)})` : name;
}

function isOptionDisabled(option: GroupOption) {
    return option.id !== selectedOptionId.value && option.isSoldOut(props.item) && !canChooseSoldOut();
}

function setOption(id: string) {
    const choice = props.choice;
    if (choice.type !== 'option') {
        return;
    }
    const option = choice.options.find(o => o.id === id);
    if (!option) {
        return;
    }
    props.item.options = [
        ...props.item.options.filter(o => o.optionMenu.id !== choice.menu.id),
        RegisterItemOption.create({
            optionMenu: choice.menu,
            option,
            amount: 1,
        }),
    ];
    afterChange();
}

function afterChange() {
    props.item.checkout.updatePrices();

    // The previous choice might have caused the error (e.g. sold out)
    props.item.cartError = null;
    try {
        props.item.validate();
    } catch (e) {
        if (isSimpleError(e) || isSimpleErrors(e)) {
            props.item.cartError = e;
            return;
        }
        throw e;
    }
}
</script>

<style lang="scss" scoped>
.register-item-choice-dropdown {
    padding: 6px 0 4px 0;
}
</style>
