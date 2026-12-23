<template>
    <SaveView :title="title" :loading="saving" :save-text="isLastStep ? $t('Doorgaan naar Stripe') : $t('%16p')" save-icon-right="arrow-right" prefer-large-button @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('Stripe wil weten waarvoor je betalingen ontvangt. Klanten zien dit niet.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox :label="$t('Soort organisatie')" :error="categoryError" width="full">
            <STDropdown v-model="category" :options="options" searchable width="full" :label="$t('Soort organisatie')" :placeholder="$t('Kies wat het best past')" data-testid="stripe-category" />
        </STInputBox>

        <STInputBox :label="$t('%6o')" :error="descriptionError" width="full">
            <template #default="{ id, describedBy }">
                <STTextarea :id="id" v-model="description" :aria-describedby="describedBy" data-testid="stripe-description" />
            </template>
        </STInputBox>
        <STSecondaryText :label="$t('We vulden dit al in op basis van wat je in Stamhoofd doet. Pas het aan als het niet klopt.')" />

        <StripeCompanyNumberMessageBox v-if="isLastStep" class="preparation" :company="company" />
        <StripeNewTabMessageBox v-if="isLastStep" class="preparation" :text="$t('Hou je identiteitsbewijs, je rekeningnummer en, als je die hebt, je statuten bij de hand.')" />
    </SaveView>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { Company } from '@stamhoofd/structures';
import { MerchantCategory, MerchantCategoryHelper } from '@stamhoofd/structures/MerchantCategory.js';
import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STTextarea from '@stamhoofd/ui/inputs/STTextarea.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { ref, watch } from 'vue';
import StripeCompanyNumberMessageBox from './StripeCompanyNumberMessageBox.vue';
import StripeNewTabMessageBox from './StripeNewTabMessageBox.vue';
import type { StripeDraft } from './stripeDraftStorage';
import { useStripeOnboardingStep } from './useStripeOnboarding';

const props = defineProps<{
    draft: StripeDraft;
    company: Company;
    /** The next handler opens Stripe instead of another step. */
    isLastStep: boolean;
    nextHandler: () => Promise<void>;
}>();

/** Stripe refuses shorter descriptions. */
const minimumDescriptionLength = 10;

const title = $t('Wat organiseer of verkoop je?');
const errors = useErrors();
const dismiss = useDismiss();
const saving = ref(false);

/** Undefined until something is chosen, null when nothing fits. */
const category = ref<MerchantCategory | null | undefined>(props.draft.body.category ?? (props.draft.isOtherCategory ? null : undefined));
const categoryError = ref<string | undefined>();
const description = ref(props.draft.body.productDescription ?? '');
const descriptionError = ref<string | undefined>();

const options: DropdownOption<MerchantCategory | null>[] = [
    ...Object.values(MerchantCategory).map(value => ({ value, label: MerchantCategoryHelper.getName(value) })),
    { value: null, label: $t('Iets anders'), description: $t('Je kiest het juiste type dan bij Stripe.') },
];

watch(category, (value) => {
    categoryError.value = undefined;
    props.draft.body.category = value ?? null;
    props.draft.isOtherCategory = value === null;
});

watch(description, (value) => {
    descriptionError.value = undefined;
    props.draft.body.productDescription = value.trim();
});

useStripeOnboardingStep('activity', goNext);

async function goNext() {
    if (saving.value) {
        return;
    }
    errors.errorBox = null;

    if (category.value === undefined) {
        categoryError.value = $t('Kies wat het best past');
    }
    if (description.value.trim().length < minimumDescriptionLength) {
        descriptionError.value = $t('Schrijf minstens één korte zin');
    }
    if (categoryError.value || descriptionError.value) {
        return;
    }

    saving.value = true;
    try {
        await props.nextHandler();
        if (props.isLastStep) {
            await dismiss({ force: true });
        }
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}

defineExpose({
    // Otherwise an error is not visible, or a second account can be created at the same time
    shouldNavigateAway: () => !props.isLastStep || !saving.value,
});
</script>

<style scoped>
.preparation {
    margin-top: 15px;
}
</style>
