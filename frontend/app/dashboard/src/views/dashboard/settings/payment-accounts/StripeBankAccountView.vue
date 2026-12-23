<template>
    <SaveView :title="title" :loading="creating" :save-text="$t('Doorgaan naar Stripe')" save-icon-right="arrow-right" prefer-large-button @save="create">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('Stripe stort de online betalingen door naar deze rekening. De rekening moet op naam staan van {company}.', { company: company.name }) }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <IBANInput v-model="iban" :title="$t('Rekeningnummer')" :validator="errors.validator" />
        <STInputBox :label="$t('Naam van de rekeninghouder')" :error="holderNameError">
            <template #default="{ id, describedBy }">
                <STInput :id="id" v-model="holderName" :aria-describedby="describedBy" data-testid="bank-account-holder" />
            </template>
        </STInputBox>

        <STMessageBox class="preparation">
            <template v-if="!isNative">
                {{ $t('Stripe opent in een nieuw tabblad.') }}
            </template>
            {{ $t('Je kijkt daar alles na, toont je identiteitsbewijs en aanvaardt de voorwaarden.') }}
            <template #button>
                <STButton variant="outline" size="small" icon="book" :href="$domains.getDocs('stripe')" target="_blank">
                    {{ $t('Lees de gids') }}
                </STButton>
            </template>
        </STMessageBox>
    </SaveView>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import IBANInput from '@stamhoofd/components/inputs/IBANInput.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import type { Company } from '@stamhoofd/structures';
import type { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { StripeBankAccount } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { ref, watch } from 'vue';

const props = defineProps<{
    draft: ConnectStripeBody;
    company: Company;
    /** Creates the account and opens Stripe. */
    createHandler: (body: ConnectStripeBody) => Promise<void>;
}>();

const title = $t('Waar wil je het geld ontvangen?');
const errors = useErrors();
const dismiss = useDismiss();
const creating = ref(false);
const isNative = AppManager.shared.isNative;

const iban = ref<string | null>(props.draft.bankAccount?.iban ?? null);
const holderName = ref(props.draft.bankAccount?.holderName ?? props.company.name);
const holderNameError = ref<string | undefined>();

watch([iban, holderName], () => {
    holderNameError.value = undefined;
    props.draft.bankAccount = iban.value ? StripeBankAccount.create({ iban: iban.value, holderName: holderName.value.trim() }) : null;
});

async function create() {
    if (creating.value) {
        return;
    }
    errors.errorBox = null;

    const isValid = await errors.validator.validate();
    holderNameError.value = holderName.value.trim() ? undefined : $t('Vul de naam van de rekeninghouder in');
    if (!isValid || holderNameError.value) {
        return;
    }

    creating.value = true;
    try {
        await props.createHandler(props.draft);
        await dismiss({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        creating.value = false;
    }
}
</script>

<style scoped>
.preparation {
    margin-top: 15px;
}
</style>
