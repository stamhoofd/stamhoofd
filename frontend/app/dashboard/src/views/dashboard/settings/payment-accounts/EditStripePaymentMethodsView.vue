<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" @save="save">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('Kies welke betaalmethodes je met {name} kan gebruiken. Daarna zet je ze aan bij je webshops en inschrijvingen.', { name: account.name || $t('%e') }) }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <StripePaymentMethodsInput v-model="paymentMethods" />
    </SaveView>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import type { PaymentMethod, StripeAccount } from '@stamhoofd/structures';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref } from 'vue';
import StripePaymentMethodsInput from './StripePaymentMethodsInput.vue';

const props = defineProps<{
    account: StripeAccount;
    saveHandler: (paymentMethods: PaymentMethod[]) => Promise<void>;
}>();

const title = $t('Betaalmethodes wijzigen');
const errors = useErrors();
const dismiss = useDismiss();
const saving = ref(false);
const initialMethods = props.account.requestedPaymentMethods;
const paymentMethods = ref(initialMethods);

const hasChanges = computed(() => paymentMethods.value.length !== initialMethods.length || paymentMethods.value.some(m => !initialMethods.includes(m)));

async function save() {
    if (saving.value) {
        return;
    }
    errors.errorBox = null;

    saving.value = true;
    try {
        await props.saveHandler(paymentMethods.value);
        await dismiss({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}

async function shouldNavigateAway() {
    if (saving.value) {
        // Otherwise an error is not visible
        return false;
    }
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
