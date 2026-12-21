<template>
    <STListItem class="right-stack" :selectable="canEdit" data-testid="register-item-row" @click="canEdit ? editMe() : undefined">
        <template v-if="showGroup" #left>
            <RegistrationGroupThumbnail :group="item.group" :badge="item.replaceRegistrations.length ? { icon: 'sync' } : undefined" />
        </template>
        <template v-else #left>
            <MemberThumbnail :member="item.member" :badge="item.group.type === GroupType.WaitingList ? { icon: 'clock' } : (item.replaceRegistrations.length ? { icon: 'sync' } : null)" />
        </template>

        <template v-if="showGroup">
            <p class="style-title-prefix-list">
                {{ item.organization.name }}
            </p>

            <h3 class="style-title-list">
                {{ item.group.settings.name }}
                <span v-if="item.group.settings.period && item.group.type === GroupType.Membership" class="title-suffix">{{ item.group.settings.period.nameShort }}</span>
            </h3>

            <p class="style-description-small">
                {{ item.member.patchedMember.name }}
            </p>
        </template>
        <template v-else>
            <h3 class="style-title-list">
                {{ item.member.patchedMember.name }}
            </h3>
        </template>

        <p v-if="description" class="style-description-small pre-wrap" v-text="description" />

        <template v-if="item.totalPrice !== 0">
            <footer>
                <p class="style-price" data-testid="register-item-price">
                    {{ formatPrice(item.totalPrice) }}
                </p>
            </footer>
        </template>

        <template v-if="item.calculatedPriceDueLater > 0">
            <footer>
                <p class="style-price">
                    {{ formatPrice(item.calculatedPriceDueLater) }} {{ $t('%fd') }}
                </p>
            </footer>
        </template>

        <p v-if="missingData.length" class="error-box small" data-testid="register-item-missing-data">
            {{ $t('Ontbrekende gegevens: {fields}', {fields: Formatter.joinLast(missingData, ', ', ' ' + $t('%M1') + ' ')}) }}

            <span class="button text">
                <span>{{ $t('Aanvullen') }}</span>
                <span class="icon arrow-right-small" />
            </span>
        </p>

        <p v-if="item.cartError" class="error-box small">
            {{ item.cartError.getHuman() }}

            <span v-if="canEdit" class="button text">
                <span>{{ $t('%fe') }}</span>
                <span class="icon arrow-right-small" />
            </span>
        </p>

        <template #right>
            <STDropdown v-if="inlineChoice?.type === 'price'" :model-value="item.groupPrice.id" size="small" :label="$t('%62')" data-testid="register-item-price-choice" @click.stop @update:model-value="setPrice">
                <option v-for="price in inlineChoice.prices" :key="price.id" :value="price.id" :disabled="isPriceDisabled(price)">
                    {{ getPriceLabel(price) }}
                </option>
            </STDropdown>
            <STDropdown v-else-if="inlineChoice?.type === 'option'" :model-value="getSelectedOptionId(inlineChoice.menu)" size="small" :label="inlineChoice.menu.name" data-testid="register-item-option-choice" @click.stop @update:model-value="setOption(inlineChoice.menu, $event)">
                <option v-for="option in inlineChoice.options" :key="option.id" :value="option.id" :disabled="isOptionDisabled(option)">
                    {{ getOptionLabel(option) }}
                </option>
            </STDropdown>
            <button class="button icon trash gray" type="button" @click.stop="deleteMe()" />
            <button v-if="canEdit" class="button icon edit gray" type="button" />
        </template>
    </STListItem>
</template>

<script setup lang="ts">
import type { GroupOption, GroupOptionMenu, GroupPrice, RegisterItem } from '@stamhoofd/structures';
import { GroupType, RegisterItemOption } from '@stamhoofd/structures';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import { useAppContext } from '#context/appContext.ts';
import { useContext } from '#hooks/useContext.ts';
import { getRegisterItemMissingData, useCheckoutRegisterItem } from '#members/checkout/useCheckoutRegisterItem.ts';
import MemberThumbnail from '#thumbnails/MemberThumbnail.vue';
import RegistrationGroupThumbnail from '#thumbnails/RegistrationGroupThumbnail.vue';

const props = withDefaults(
    defineProps<{
        item: RegisterItem;
        showGroup?: boolean;
    }>(),
    {
        showGroup: true,
    },
);

const app = useAppContext();
const context = useContext();
const isAdmin = app === 'dashboard' || app === 'admin';

// Members always complete their data before an item is added to the cart, admins can add members to the cart directly
const missingData = computed(() => isAdmin ? getRegisterItemMissingData(props.item, context.value) : []);

// We do some caching here to prevent too many calculations on cart changes
const canEdit = computed(() => props.item.showItemView || missingData.value.length > 0);

type InlineChoice = { type: 'price'; prices: GroupPrice[] } | { type: 'option'; menu: GroupOptionMenu; options: GroupOption[] };

/**
 * When there is only one thing to choose, admins can change it in the cart without opening the register item view.
 */
const inlineChoice = computed((): InlineChoice | null => {
    if (!isAdmin) {
        return null;
    }
    const prices = props.item.getFilteredPrices();
    const menus = props.item.getFilteredOptionMenus();

    if (prices.length > 1 && menus.length === 0) {
        return { type: 'price', prices };
    }

    if (prices.length <= 1 && menus.length === 1 && !menus[0].multipleChoice) {
        const menu = menus[0];
        const options = props.item.getFilteredOptions(menu);
        if (options.length > 1 && !options.some(o => o.allowAmount)) {
            return { type: 'option', menu, options };
        }
    }
    return null;
});

const description = computed(() => {
    const choice = inlineChoice.value;
    if (!choice) {
        return props.item.description;
    }

    // The inline choice already shows the selected price or option
    const selectedLine = choice.type === 'price'
        ? props.item.groupPrice.name.toString()
        : props.item.options.filter(o => o.optionMenu.id === choice.menu.id).map(o => o.optionMenu.name + ': ' + o.option.name)[0];

    return props.item.description.split('\n').filter(line => line !== selectedLine).join('\n');
});

const checkoutRegisterItem = useCheckoutRegisterItem();

async function deleteMe() {
    props.item.checkout.remove(props.item);
}

async function editMe() {
    await checkoutRegisterItem({
        item: props.item,
        startCheckoutFlow: false,
        displayOptions: { action: 'present', modalDisplayStyle: 'popup' },
    });
}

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

function setPrice(id: string) {
    const price = inlineChoice.value?.type === 'price' ? inlineChoice.value.prices.find(p => p.id === id) : null;
    if (!price) {
        return;
    }
    props.item.groupPrice = price;
    props.item.checkout.updatePrices();
}

function getOptionLabel(option: GroupOption) {
    const amount = option.price.forMember(props.item.member);
    const name = option.name || $t('%CL');
    return amount ? `${name} (${Formatter.price(amount)})` : name;
}

function isOptionDisabled(option: GroupOption) {
    return option.id !== getSelectedOptionId(inlineChoice.value?.type === 'option' ? inlineChoice.value.menu : null) && option.isSoldOut(props.item) && !canChooseSoldOut();
}

function getSelectedOptionId(menu: GroupOptionMenu | null) {
    if (!menu) {
        return null;
    }
    return props.item.options.find(o => o.optionMenu.id === menu.id)?.option.id ?? null;
}

function setOption(menu: GroupOptionMenu, id: string) {
    const option = props.item.getFilteredOptions(menu).find(o => o.id === id);
    if (!option) {
        return;
    }
    props.item.options = [
        ...props.item.options.filter(o => o.optionMenu.id !== menu.id),
        RegisterItemOption.create({
            optionMenu: menu,
            option,
            amount: 1,
        }),
    ];
    props.item.checkout.updatePrices();
}

</script>
