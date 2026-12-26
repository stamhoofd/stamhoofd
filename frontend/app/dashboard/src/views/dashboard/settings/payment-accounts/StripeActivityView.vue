<template>
    <SaveView :title="title" :loading="saving" :action="isLastStep ? { type: 'next', text: $t('%aLz') } : { type: 'next' }" @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('%aM6') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox :label="$t('%aOA')" :error="categoryError" width="full">
            <STDropdown v-model="category" :options="options" searchable width="full" :label="$t('%aOA')" :placeholder="$t('%aL7')" data-testid="stripe-category" />
        </STInputBox>

        <STInputBox :label="$t('%6o')" :error="descriptionError" width="full">
            <template #default="{ id, describedBy }">
                <STTextarea :id="id" v-model="description" :aria-describedby="describedBy" data-testid="stripe-description" />
            </template>
        </STInputBox>
        <STSecondaryText :label="$t('%aKN')" />

        <StripeCompanyNumberMessageBox v-if="isLastStep" class="preparation" :company="company" />
        <StripeNewTabMessageBox v-if="isLastStep" class="preparation" :text="$t('%aOQ')" />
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

const title = $t('%aMR');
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
    { value: null, label: $t('%aSG'), description: $t('%aMV') },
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
        categoryError.value = $t('%aL7');
    }
    if (description.value.trim().length < minimumDescriptionLength) {
        descriptionError.value = $t('%aJ8');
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
    // Otherwise the next step opens after going back, or a second account can be created at the same time
    shouldNavigateAway: () => !saving.value,
});
</script>

<style scoped>
.preparation {
    margin-top: 15px;
}
</style>
