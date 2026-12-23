<template>
    <SaveView :title="title" :loading="saving" :save-text="$t('%16p')" save-icon-right="arrow-right" prefer-large-button @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>
            {{ description }}
            <template v-if="draft.persons.length > 1">
                {{ $t('Duid de vertegenwoordiger aan: die persoon rondt de registratie bij Stripe af en toont daar een identiteitsbewijs.') }}
            </template>
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList v-if="draft.persons.length > 1">
            <STRadioListItem
                v-for="person of draft.persons"
                :key="person.id"
                v-model="representativeId"
                :value="person.id"
                name="stripe-representative"
                :title="person.name || $t('Naamloos')"
                :description="getDescription(person)"
                data-testid="stripe-person"
            >
                <template #right>
                    <STButton variant="icon" icon="edit" :label="$t('Persoon bewerken')" @click="editPerson(person)" />
                </template>
                <template v-if="!isComplete(person)" #footer>
                    <StripeIncompletePersonMessageBox @edit="editPerson(person)" />
                </template>
            </STRadioListItem>
        </STList>
        <STList v-else>
            <STListItem v-for="person of draft.persons" :key="person.id" data-testid="stripe-person">
                <STListItemTitle :title="person.name || $t('Naamloos')" :level="2" />
                <STSecondaryText v-if="getDescription(person)" :label="getDescription(person)" />

                <template #right>
                    <STButton variant="icon" icon="edit" :label="$t('Persoon bewerken')" @click="editPerson(person)" />
                </template>
                <template v-if="!isComplete(person)" #footer>
                    <StripeIncompletePersonMessageBox @edit="editPerson(person)" />
                </template>
            </STListItem>
        </STList>

        <template v-if="stakeholders !== 'one-person'">
            <STCard v-if="visibleSuggestions.length" :title="$t('Suggesties')" title-position="above">
                <STList>
                    <STListItem v-for="person of visibleSuggestions" :key="person.id" data-testid="stripe-person-suggestion">
                        <STListItemTitle :title="person.name || $t('Naamloos')" />
                        <STSecondaryText v-if="person.email" :label="person.email" />
                        <template #right>
                            <STButton variant="outline" size="small" icon="add" @click="addSuggestion(person)">
                                {{ $t('%SN') }}
                            </STButton>
                        </template>
                    </STListItem>
                </STList>
            </STCard>

            <STButtonBar>
                <STButton variant="text" icon="add" data-testid="add-person" @click="addPerson">
                    {{ visibleSuggestions.length ? $t('Iemand anders toevoegen') : (stakeholders === 'directors-and-owners' ? $t('Bestuurder of eigenaar toevoegen') : $t('Bestuurder toevoegen')) }}
                </STButton>
            </STButtonBar>

            <STList v-if="draft.persons.length">
                <STCheckboxListItem
                    v-model="draft.hasAllPersons"
                    :title="stakeholders === 'directors-and-owners' ? $t('Dit zijn alle bestuurders en eigenaars') : $t('Dit zijn alle bestuurders')"
                    :description="$t('Laat dit uit als er nog iemand ontbreekt. Je vult die persoon dan aan bij Stripe.')"
                    data-testid="has-all-persons"
                />
            </STList>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { usePresent } from '@stamhoofd/browser-navigation';
import { SimpleError } from '@stamhoofd/common-errors';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { Company } from '@stamhoofd/structures';
import type { CompanyStakeholders } from '@stamhoofd/structures/CompanyLegalForm.js';
import type { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import STCard from '@stamhoofd/ui/layout/STCard.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref } from 'vue';
import StripeIncompletePersonMessageBox from './StripeIncompletePersonMessageBox.vue';

const props = defineProps<{
    draft: ConnectStripeBody;
    company: Company;
    stakeholders: CompanyStakeholders;
    suggestions: StripePerson[];
    nextHandler: () => Promise<void>;
}>();

const present = usePresent();
const errors = useErrors();
const saving = ref(false);
const organization = useRequiredOrganization();
const organizationAddresses = [organization.value.address, props.company.address].filter(a => a !== null);
const visibleSuggestions = computed(() => props.suggestions.filter(s => !props.draft.persons.some(p => p.id === s.id)));

const privacy = $t('We geven deze gegevens enkel door aan Stripe en bewaren ze niet.');
const { title, description } = {
    'one-person': {
        title: $t('Wie ben je?'),
        description: $t('Stripe moet wettelijk weten wie het geld ontvangt.') + ' ' + privacy,
    },
    'directors': {
        title: $t('Wie zit er in het bestuur?'),
        description: $t('Stripe moet wettelijk weten wie je organisatie bestuurt.') + ' ' + privacy,
    },
    'directors-and-owners': {
        title: $t('Wie zijn de bestuurders en eigenaars?'),
        description: $t('Stripe moet wettelijk weten wie het bedrijf bestuurt en wie er minstens 25% van bezit.') + ' ' + privacy,
    },
}[props.stakeholders];

function getDescription(person: StripePerson) {
    const roles = props.stakeholders === 'one-person'
        ? []
        : [
                person.isRepresentative ? $t('Vertegenwoordiger') : null,
                person.title,
                person.isOwner ? $t('Eigenaar') : null,
            ];
    return [roles.filter(Boolean).join(' · '), person.email].filter(Boolean).join('\n');
}

/** Stripe only requires the phone number of the representative. */
function isComplete(person: StripePerson) {
    return !!(person.firstName && person.lastName && person.birthDay && person.email && person.address)
        && (!person.isRepresentative || !!person.phone);
}

const representativeId = computed({
    get: () => props.draft.persons.find(p => p.isRepresentative)?.id,
    set: (id) => {
        const { draft } = props;
        draft.persons = draft.persons.map(p => p.patch({ isRepresentative: p.id === id }));
    },
});

/** The first person is the representative until the administrator chooses somebody else. */
function isFirstPerson() {
    return props.draft.persons.length === 0;
}

async function addSuggestion(suggestion: StripePerson) {
    const person = suggestion.patch({ isRepresentative: isFirstPerson() });
    // The form warns when somebody seems to live at the address of the organization, and asks who owns a company
    const hasOrganizationAddress = organizationAddresses.some(a => person.address?.equals(a));
    if (props.stakeholders === 'directors' && isComplete(person) && !hasOrganizationAddress) {
        savePerson(person);
        return;
    }
    await presentPerson(person, true);
}

async function addPerson() {
    const person = StripePerson.create({ title: $t('Bestuurder'), isRepresentative: isFirstPerson() });
    await presentPerson(person, true);
}

async function editPerson(person: StripePerson) {
    await presentPerson(person, false);
}

function savePerson(person: StripePerson) {
    const { draft } = props;
    draft.persons = draft.persons.some(p => p.id === person.id)
        ? draft.persons.map(p => p.id === person.id ? person : p)
        : [...draft.persons, person];
}

function deletePerson(person: StripePerson) {
    const { draft } = props;
    draft.persons = draft.persons.filter(p => p.id !== person.id);
    if (person.isRepresentative) {
        representativeId.value = draft.persons[0]?.id;
    }
}

async function presentPerson(person: StripePerson, isNew: boolean) {
    const { stakeholders } = props;
    await present({
        components: [
            AsyncComponent(() => import('./EditStripePersonView.vue'), {
                person,
                isNew,
                stakeholders,
                organizationAddresses,
                saveHandler: savePerson,
                deleteHandler: isNew || stakeholders === 'one-person' ? null : () => deletePerson(person),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function goNext() {
    if (saving.value) {
        return;
    }
    errors.errorBox = null;

    if (props.draft.persons.length === 0) {
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'missing_persons',
            message: 'No persons added',
            human: $t('Voeg minstens één persoon toe.'),
        }));
        return;
    }

    const incomplete = props.draft.persons.find(p => !isComplete(p));
    if (incomplete) {
        await editPerson(incomplete);
        return;
    }

    saving.value = true;
    try {
        await props.nextHandler();
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}
</script>
