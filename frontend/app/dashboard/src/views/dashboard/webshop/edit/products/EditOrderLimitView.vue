<template>
    <SaveView :title="title" :disabled="!isNew && !hasChanges" @save="save" v-on="!isNew ? { delete: deleteMe } : {}">
        <STTitle :level="1">
            {{ title }}
        </STTitle>
        <p>{{ simplerSetting }}</p>
        <p>{{ description }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox :label="$t('%Zx4')">
            <STNumberInput v-model="maximum" :label="$t('%Zx4')" :min="1" :fraction-digits="0" :required="true" data-testid="order-limit-maximum" />
        </STInputBox>

        <STList>
            <STRadioListItem v-model="selectsAll" :value="true" name="order-limit-selection" :title="isTickets ? $t('Alle tickets samen') : $t('Alle artikels samen')" data-testid="order-limit-all" />
            <STRadioListItem v-model="selectsAll" :value="false" name="order-limit-selection" :title="isTickets ? $t('Bepaalde tickets samen') : $t('Bepaalde artikels samen')" data-testid="order-limit-selection" />
        </STList>

        <template v-if="!selectsAll">
            <template v-if="webshop.categories.length > 0">
                <STSeparator />
                <STTitle :level="2">
                    {{ $t('%LL') }}
                </STTitle>
                <STList>
                    <STCheckboxListItem
                        v-for="category of webshop.categories"
                        :key="category.id"
                        data-testid="order-limit-category"
                        :title="category.name || $t('%CL')"
                        :model-value="categoryIds.has(category.id)"
                        @update:model-value="toggle(categoryIds, category.id, $event)"
                    />
                </STList>
            </template>

            <STSeparator />
            <STTitle :level="2">
                {{ isTickets ? $t('%1AU') : $t('%Rv') }}
            </STTitle>
            <STList>
                <STCheckboxListItem
                    v-for="product of webshop.products"
                    :key="product.id"
                    data-testid="order-limit-product"
                    :title="product.name || $t('%CL')"
                    :description="product.dateRange ? Formatter.capitalizeFirstLetter(product.dateRange.toString()) : undefined"
                    :disabled="isInSelectedCategory(product)"
                    :model-value="productIds.has(product.id) || isInSelectedCategory(product)"
                    @update:model-value="toggle(productIds, product.id, $event)"
                />
            </STList>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { usePop } from '@stamhoofd/browser-navigation';
import { SimpleError } from '@stamhoofd/common-errors';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import type { PrivateWebshop, Product } from '@stamhoofd/structures';
import { WebshopAuthType, WebshopTicketType } from '@stamhoofd/structures';
import type { OrderLimit } from '@stamhoofd/structures/webshops/OrderLimit.js';
import { OrderLimitSelection } from '@stamhoofd/structures/webshops/OrderLimit.js';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STNumberInput from '@stamhoofd/ui/inputs/STNumberInput.vue';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import { getOrderLimitTitle } from './orderLimitTitle';

const props = defineProps<{
    limit: OrderLimit;
    isNew: boolean;
    webshop: PrivateWebshop;
    saveHandler: (settings: { maximum: number; selection: OrderLimitSelection | null }) => void;
    deleteHandler?: () => void;
}>();

const pop = usePop();
const errors = useErrors();

const perPerson = props.webshop.meta.authType === WebshopAuthType.Required;
const isTickets = props.webshop.meta.ticketType === WebshopTicketType.Tickets;
const title = getOrderLimitTitle(props.webshop);
const simplerSetting = isTickets
    ? $t('Gebruik dit enkel als het maximum telt voor verschillende tickets samen. Wil je één ticket beperken? Doe dat dan bij de instellingen van dat ticket.')
    : $t('Gebruik dit enkel als het maximum telt voor verschillende artikels samen. Wil je één artikel beperken? Doe dat dan bij de instellingen van dat artikel.');
const description = perPerson
    ? $t('Alle bestellingen van dezelfde persoon tellen samen.')
    // Most organizations don't have the setting to require a login
    : useFeatureFlag()('webshop-auth')
        ? $t('Iemand kan wel meerdere keren bestellen. Verplicht gebruikers om in te loggen om alle bestellingen van dezelfde persoon samen te tellen.')
        : $t('Iemand kan wel meerdere keren bestellen.');

const maximum = ref<number | null>(props.limit.maximum);
const selectsAll = ref<boolean | undefined>(props.limit.selection === null);
const productIds = ref(new Set(props.limit.selection?.productIds));
const categoryIds = ref(new Set(props.limit.selection?.categoryIds));

const selection = computed(() => {
    if (selectsAll.value) {
        return null;
    }
    // Drops the ids of products and categories that no longer exist
    return OrderLimitSelection.create({
        productIds: props.webshop.products.map(p => p.id).filter(id => productIds.value.has(id)),
        categoryIds: props.webshop.categories.map(c => c.id).filter(id => categoryIds.value.has(id)),
    });
});

const hasChanges = computed(() => {
    const original = props.limit.selection;
    return maximum.value !== props.limit.maximum
        || (selection.value === null) !== (original === null)
        || !isSame(productIds.value, original?.productIds)
        || !isSame(categoryIds.value, original?.categoryIds);
});

function isSame(ids: Set<string>, original: string[] = []) {
    return ids.size === original.length && original.every(id => ids.has(id));
}

function isInSelectedCategory(product: Product) {
    return props.webshop.categories.some(c => categoryIds.value.has(c.id) && c.productIds.includes(product.id));
}

function toggle(ids: Set<string>, id: string, selected: boolean) {
    if (selected) {
        ids.add(id);
    } else {
        ids.delete(id);
    }
}

function save() {
    if (selection.value && selection.value.productIds.length === 0 && selection.value.categoryIds.length === 0) {
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'invalid_field',
            message: 'No products selected',
            human: isTickets ? $t('Duid minstens één ticket aan.') : $t('Duid minstens één artikel aan.'),
        }));
        return;
    }
    props.saveHandler({ maximum: maximum.value ?? 1, selection: selection.value });
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

async function deleteMe() {
    if (!await CenteredMessage.confirm({ title: $t('Dit maximum verwijderen?'), confirmText: $t('%CJ') })) {
        return;
    }
    props.deleteHandler?.();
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

defineExpose({ shouldNavigateAway });
</script>
