<template>
    <SaveView :title="title" :loading="saving" :save-text="$t('%16p')" save-icon-right="arrow-right" prefer-large-button @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('Deze persoon vertegenwoordigt je organisatie, rondt de registratie bij Stripe af en toont daar een identiteitsbewijs.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList>
            <STRadioListItem
                v-for="person of draft.persons"
                :key="person.id"
                v-model="representativeId"
                :value="person.id"
                name="stripe-representative"
                :title="person.name"
                :description="[person.title, person.email].filter(Boolean).join('\n')"
                data-testid="stripe-representative"
            >
                <PhoneInput v-model="phone" :title="$t('%wD')" :placeholder="$t('%2k')" nullable :required="true" :validator="errors.validator" />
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

const props = defineProps<{
    draft: ConnectStripeBody;
    nextHandler: () => Promise<void>;
}>();

const title = $t('Wie is de vertegenwoordiger?');
const errors = useErrors();
const user = useUser();
const saving = ref(false);

const representative = guessStripeRepresentative(props.draft.persons, user.value);
const representativeId = ref(representative?.id);
const phone = ref<string | null>(representative?.phone ?? null);

watch(representativeId, (id) => {
    phone.value = props.draft.persons.find(p => p.id === id)?.phone ?? null;
});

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
        const { draft } = props;
        draft.persons = draft.persons.map((person) => {
            const isRepresentative = person.id === representativeId.value;
            return person.patch(isRepresentative ? { isRepresentative, phone: phone.value } : { isRepresentative });
        });
        await props.nextHandler();
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}
</script>
