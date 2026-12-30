<template>
    <SaveView :title="title" :loading="loading" :action="{ type: 'next' }" :error-box="errors.errorBox" @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('Met credits betaal je Stamhoofd vooraf. Nieuwe aanrekeningen worden er automatisch mee betaald, zonder dat je telkens een betaling of bestelbon nodig hebt.') }}</p>

        <STMessageBox data-testid="credits-no-refund">
            {{ $t('Credits betalen we niet terug. Koop dus niet meer aan dan je nodig hebt.') }}
        </STMessageBox>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox :title="$t('Bedrag (incl. btw)')" error-fields="credits" :error-box="errors.errorBox">
            <STPriceInput v-model="credits" :min="MINIMUM_CREDITS_PURCHASE" data-testid="credits-price" />
        </STInputBox>
        <STSecondaryText :label="$t('Je koopt minstens voor {price} credits. Wat je niet meteen gebruikt, blijft staan voor later.', { price: formatPrice(MINIMUM_CREDITS_PURCHASE) })" />

        <STSeparator />
        <STTitle :level="2">
            {{ $t('Waarvoor koop je credits aan?') }}
        </STTitle>
        <p>{{ $t('Dit komt op de pro forma en de factuur, zodat je aankoopdienst weet waarover het gaat. Je kan de credits altijd voor alles gebruiken.') }}</p>

        <STList>
            <STCheckboxListItem v-for="purpose of Object.values(CreditPurpose)" :key="purpose" :title="CreditPurposeHelper.getName(purpose)" :model-value="purposes.includes(purpose)" :data-testid="'credit-purpose-' + purpose" @update:model-value="setPurpose(purpose, $event)" />
        </STList>
    </SaveView>
</template>

<script lang="ts" setup>
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { CreditPurpose, CreditPurposeHelper, MINIMUM_CREDITS_PURCHASE } from '@stamhoofd/structures/billing/CreditBalance.js';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STPriceInput from '@stamhoofd/ui/inputs/STPriceInput.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { ref } from 'vue';
import type { OrganizationCheckoutViewModel } from '../packages/OrganizationCheckoutViewModel';

const props = defineProps<{
    model: OrganizationCheckoutViewModel;
    saveHandler: (navigate: NavigationActions) => Promise<void>;
}>();

const title = $t('Credits aankopen');
const errors = useErrors();
const loading = ref(false);
const navigate = useNavigationActions();

const credits = ref(props.model.checkout.purchases.credits);

const purposes = ref([...props.model.checkout.purchases.creditPurposes]);

function setPurpose(purpose: CreditPurpose, selected: boolean) {
    purposes.value = purposes.value.filter(p => p !== purpose);
    if (selected) {
        purposes.value.push(purpose);
    }
}

async function goNext() {
    if (loading.value) {
        return;
    }
    loading.value = true;
    errors.errorBox = null;

    try {
        props.model.checkout.purchases.credits = credits.value;
        props.model.checkout.purchases.creditPurposes = purposes.value;
        await props.saveHandler(navigate);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        loading.value = false;
    }
}
</script>
