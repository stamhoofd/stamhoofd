<template>
    <SaveView :title="title" :loading="saving" :save-text="$t('%16p')" save-icon-right="arrow-right" prefer-large-button @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('Deze persoon vertegenwoordigt je organisatie, rondt de registratie bij Stripe af en toont daar een identiteitsbewijs als Stripe ernaar vraagt.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList>
            <STRadioListItem
                v-for="person of directors"
                :key="person.id"
                v-model="representativeId"
                :value="person.id"
                name="stripe-representative"
                :title="person.name"
                :description="[person.title, person.email].filter(Boolean).join('\n')"
                data-testid="stripe-representative"
            >
                <template v-if="withoutPhone.has(person.id)" #default>
                    <PhoneInput v-model="phone" :title="$t('%wD')" :placeholder="$t('%2k')" nullable :required="true" :validator="errors.validator" />
                </template>
            </STRadioListItem>
        </STList>
    </SaveView>
</template>

<script lang="ts" setup>
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useUser } from '@stamhoofd/components/hooks/useUser';
import PhoneInput from '@stamhoofd/components/inputs/PhoneInput.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { ref, watch } from 'vue';
import { guessStripeRepresentative } from './getStripePersonSuggestions';
import { useStripeOnboardingStep } from './useStripeOnboarding';

const props = defineProps<{
    draft: ConnectStripeBody;
    nextHandler: () => Promise<void>;
}>();

const title = $t('Wie is de vertegenwoordiger?');
const errors = useErrors();
const user = useUser();
const saving = ref(false);

/** Somebody who only owns a part of a company can't represent it. */
const directors = props.draft.persons.filter(p => p.title !== null);
/** Decided once, so the field doesn't disappear while typing. */
const withoutPhone = new Set(directors.filter(p => !p.phone).map(p => p.id));

const representative = guessStripeRepresentative(directors, user.value);
const representativeId = ref(representative?.id);
const phone = ref<string | null>(representative?.phone ?? null);

watch(representativeId, (id) => {
    phone.value = props.draft.persons.find(p => p.id === id)?.phone ?? null;
});
watch([representativeId, phone], updateDraft);

function updateDraft() {
    const { draft } = props;
    draft.persons = draft.persons.map((person) => {
        const isRepresentative = person.id === representativeId.value;
        return person.patch(isRepresentative ? { isRepresentative, phone: phone.value } : { isRepresentative });
    });
}

useStripeOnboardingStep('persons', goNext);

async function goNext() {
    if (saving.value) {
        return;
    }
    saving.value = true;
    errors.errorBox = null;

    try {
        if (!await errors.validator.validate()) {
            return;
        }
        updateDraft();
        await props.nextHandler();
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}
</script>
