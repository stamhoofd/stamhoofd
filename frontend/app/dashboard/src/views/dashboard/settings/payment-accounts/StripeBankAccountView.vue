<template>
    <SaveView :title="title" :loading="creating" :save-text="$t('Doorgaan naar Stripe')" save-icon-right="arrow-right" prefer-large-button @save="create">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('Stripe stort de online betalingen door naar deze rekening. De rekening moet op naam staan van {company}.', { company: company.name }) }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList v-if="suggestions.length">
            <STRadioListItem
                v-for="{ bankAccount, description } of suggestions"
                :key="bankAccount.iban"
                v-model="selectedIban"
                :value="bankAccount.iban"
                name="stripe-bank-account"
                :title="bankAccount.iban"
                :description="bankAccount.holderName + '\n' + description"
                data-testid="stripe-bank-account"
            />
            <STRadioListItem v-model="selectedIban" :value="null" name="stripe-bank-account" :title="$t('Andere rekening')" data-testid="stripe-bank-account">
                <IBANInput v-model="iban" :title="$t('%kc')" :validator="errors.validator" />
                <STInputBox :label="$t('Naam van de rekeninghouder')" :error="holderNameError">
                    <template #default="{ id, describedBy }">
                        <STInput :id="id" v-model="holderName" :aria-describedby="describedBy" data-testid="bank-account-holder" />
                    </template>
                </STInputBox>
            </STRadioListItem>
        </STList>
        <template v-else>
            <IBANInput v-model="iban" :title="$t('%kc')" :validator="errors.validator" />
            <STInputBox :label="$t('Naam van de rekeninghouder')" :error="holderNameError">
                <template #default="{ id, describedBy }">
                    <STInput :id="id" v-model="holderName" :aria-describedby="describedBy" data-testid="bank-account-holder" />
                </template>
            </STInputBox>
        </template>

        <STButtonBar v-if="isDevelopment" size="small">
            <STButton variant="outline" size="small" icon="bank" data-testid="stripe-test-bank-account" @click="fillTestBankAccount">
                Testrekening invullen
            </STButton>
        </STButtonBar>

        <StripeCompanyNumberMessageBox class="preparation" :company="company" />
        <StripeNewTabMessageBox class="preparation" :text="preparation" />
    </SaveView>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import IBANInput from '@stamhoofd/components/inputs/IBANInput.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { Company } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { ConnectStripeBody, StripeBankAccount } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { ref, watch } from 'vue';
import type { StripeBankAccountSuggestion } from './getStripeBankAccountSuggestions';
import StripeCompanyNumberMessageBox from './StripeCompanyNumberMessageBox.vue';
import StripeNewTabMessageBox from './StripeNewTabMessageBox.vue';
import { useStripeOnboardingStep } from './useStripeOnboarding';

const props = defineProps<{
    draft: ConnectStripeBody;
    company: Company;
    suggestions: StripeBankAccountSuggestion[];
    /** Creates the account and opens Stripe. */
    createHandler: (body: ConnectStripeBody) => Promise<void>;
}>();

const title = $t('Waar wil je het geld ontvangen?');
// Without a company number, the form of Stripe goes through every step again
const preparation = props.company.resolvedLegalForm === CompanyLegalForm.UnincorporatedAssociation
    ? $t('Stripe toont al je gegevens nog eens. Kijk ze na, ga telkens door en aanvaard de voorwaarden. Hou je identiteitsbewijs bij de hand: Stripe kan ernaar vragen.')
    : $t('Je kijkt daar alles na en aanvaardt de voorwaarden. Hou je identiteitsbewijs bij de hand: Stripe kan ernaar vragen.');
const errors = useErrors();
const dismiss = useDismiss();
const creating = ref(false);

const saved = props.draft.bankAccount;
const isOther = !!saved && !props.suggestions.some(s => s.bankAccount.iban === saved.iban);
/** Null for another bank account. */
const selectedIban = ref<string | null | undefined>(isOther ? null : saved?.iban ?? props.suggestions[0]?.bankAccount.iban ?? null);
const iban = ref<string | null>(isOther ? saved.iban || null : null);
const holderName = ref((isOther ? saved.holderName : null) || props.company.name);
const holderNameError = ref<string | undefined>();

watch([selectedIban, iban, holderName], () => {
    holderNameError.value = undefined;
    props.draft.bankAccount = getBankAccountForDraft();
}, { immediate: true });

function getBankAccount(): StripeBankAccount {
    const suggestion = props.suggestions.find(s => s.bankAccount.iban === selectedIban.value);
    if (suggestion) {
        return suggestion.bankAccount;
    }
    return StripeBankAccount.create({ iban: iban.value ?? '', holderName: holderName.value.trim() });
}

/** Keeps the account and its holder while going back and forth between the steps. IBANInput only passes on a valid IBAN. */
function getBankAccountForDraft(): StripeBankAccount | null {
    const bankAccount = getBankAccount();
    if (selectedIban.value || bankAccount.holderName !== props.company.name) {
        return bankAccount;
    }
    // Without the name of the company, because that can still change in the first step. An empty account means that
    // none of the suggestions was right.
    return bankAccount.iban || props.suggestions.length ? StripeBankAccount.create({ ...bankAccount, holderName: '' }) : null;
}

const isDevelopment = STAMHOOFD.environment === 'development';

/** Stripe refuses real bank accounts in its test environment */
function fillTestBankAccount() {
    selectedIban.value = null;
    iban.value = 'BE62510007547061';
}

useStripeOnboardingStep('bank-account');

async function create() {
    if (creating.value) {
        return;
    }
    errors.errorBox = null;

    // Already before validating, because that can take a moment
    creating.value = true;
    try {
        // The fields for another bank account are only in the validator while they are visible
        const isValid = await errors.validator.validate();
        holderNameError.value = selectedIban.value || holderName.value.trim() ? undefined : $t('Vul de naam van de rekeninghouder in');
        if (!isValid || holderNameError.value) {
            return;
        }
        await props.createHandler(ConnectStripeBody.create({ ...props.draft, bankAccount: getBankAccount() }));
        await dismiss({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        creating.value = false;
    }
}

defineExpose({
    // Otherwise an error is not visible, or a second account can be created at the same time
    shouldNavigateAway: () => !creating.value,
});
</script>

<style scoped>
.preparation {
    margin-top: 15px;
}
</style>
