<template>
    <SaveView :title="title" :loading="saving" :disabled="!canContinue" :save-text="$t('%16p')" save-icon-right="arrow-right" prefer-large-button @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('Deze persoon vertegenwoordigt je organisatie, rondt de registratie bij Stripe af en toont daar een identiteitsbewijs als Stripe ernaar vraagt.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList>
            <STRadioListItem
                v-for="person of options"
                :key="person.id"
                v-model="representativeId"
                :value="person.id"
                name="stripe-representative"
                :title="person.name"
                :description="getDescription(person)"
                data-testid="stripe-representative"
            >
                <template v-if="!hasStripePersonDetails(person)" #default>
                    <STMessageBox variant="warning" size="small">
                        {{ $t('Deze gegevens zijn nog niet volledig.') }}
                        <template #button>
                            <STButton variant="outline" size="small" icon="edit" data-testid="complete-person" @click="editPerson(person)">
                                {{ $t('Aanvullen') }}
                            </STButton>
                        </template>
                    </STMessageBox>
                </template>
                <template v-else-if="withoutPhone.has(person.id)" #default>
                    <PhoneInput v-model="phone" :title="$t('%wD')" :placeholder="$t('%2k')" nullable :required="true" :validator="errors.validator" />
                </template>
            </STRadioListItem>
        </STList>
    </SaveView>
</template>

<script lang="ts" setup>
import { usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization';
import { useUser } from '@stamhoofd/components/hooks/useUser';
import PhoneInput from '@stamhoofd/components/inputs/PhoneInput.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { Address } from '@stamhoofd/structures';
import type { CompanyStakeholders } from '@stamhoofd/structures/CompanyLegalForm.js';
import type { ConnectStripeBody, StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref, watch } from 'vue';
import { getStripeRepresentativeWithoutTitle, guessStripeRepresentative, hasStripePersonDetails, isStripeStakeholder } from './getStripePersonSuggestions';
import { useStripeOnboardingStep } from './useStripeOnboarding';

const props = defineProps<{
    draft: ConnectStripeBody;
    stakeholders: CompanyStakeholders;
    organizationAddresses: Address[];
    nextHandler: () => Promise<void>;
}>();

const title = $t('Wie is de vertegenwoordiger?');
const errors = useErrors();
const user = useUser();
const organization = useRequiredOrganization();
const present = usePresent();
const saving = ref(false);

/** The current user continues at Stripe, so can also represent the organization without being a director. */
const outsider = getStripeRepresentativeWithoutTitle({ persons: props.draft.persons, stakeholders: props.stakeholders, user: user.value, organization: organization.value });
if (outsider && !props.draft.persons.some(p => p.id === outsider.id)) {
    const { draft } = props;
    draft.persons = [...draft.persons, outsider];
}
const optionIds = [...(outsider ? [outsider.id] : []), ...props.draft.persons.filter(p => p.title !== null).map(p => p.id)];
const options = computed(() => optionIds.flatMap(id => props.draft.persons.find(p => p.id === id) ?? []));
/** Decided once, so the field doesn't disappear while typing. */
const withoutPhone = new Set(options.value.filter(p => !p.phone).map(p => p.id));

const representative = guessStripeRepresentative(options.value, user.value);
const representativeId = ref(representative?.id);
const phone = ref<string | null>(representative?.phone ?? null);

watch(representativeId, (id) => {
    phone.value = options.value.find(p => p.id === id)?.phone ?? null;
});
watch([representativeId, phone], updateDraft);

const canContinue = computed(() => {
    const person = options.value.find(p => p.id === representativeId.value);
    return !!person && hasStripePersonDetails(person);
});

function getDescription(person: StripePerson) {
    const role = person.title ?? [
        isStripeStakeholder(person, props.stakeholders) ? $t('Eigenaar') : $t('Geen bestuurder'),
        $t('Stripe kan een volmacht van het bestuur vragen.'),
    ].join('. ');
    return [role, person.email].filter(Boolean).join('\n');
}

async function editPerson(person: StripePerson) {
    await present({
        components: [
            AsyncComponent(() => import('./EditStripePersonView.vue'), {
                person: person.patch({ isRepresentative: true }),
                isNew: false,
                // Without a role
                stakeholders: 'one-person',
                organizationAddresses: props.organizationAddresses,
                saveHandler: (saved: StripePerson) => {
                    const { draft } = props;
                    draft.persons = draft.persons.map(p => p.id === saved.id ? saved : p);
                    phone.value = saved.phone;
                },
                deleteHandler: null,
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

function updateDraft() {
    const { draft } = props;
    draft.persons = draft.persons.map((person) => {
        const isRepresentative = person.id === representativeId.value;
        return person.patch(isRepresentative ? { isRepresentative, phone: phone.value } : { isRepresentative });
    });
}

useStripeOnboardingStep('persons', goNext);

async function goNext() {
    if (saving.value || !canContinue.value) {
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
