<template>
    <SaveView :title="title" :loading="saving" :save-text="$t('%16p')" save-icon-right="arrow-right" prefer-large-button @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>{{ description }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList v-if="draft.persons.length">
            <STListItem v-for="person of draft.persons" :key="person.id" data-testid="stripe-person">
                <STListItemTitle :title="person.name || $t('Naamloos')" :level="2" />
                <STSecondaryText v-if="getDescription(person)" :label="getDescription(person)" />

                <template #right>
                    <STButton variant="icon" icon="edit" :label="$t('Persoon bewerken')" @click="editPerson(person)" />
                </template>
                <template v-if="!isComplete(person)" #footer>
                    <STMessageBox variant="warning" size="small">
                        {{ $t('Deze gegevens zijn nog niet volledig.') }}
                        <template #button>
                            <STButton variant="outline" size="small" icon="edit" data-testid="complete-person" @click="editPerson(person)">
                                {{ $t('Aanvullen') }}
                            </STButton>
                        </template>
                    </STMessageBox>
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
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import STCard from '@stamhoofd/ui/layout/STCard.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref } from 'vue';
import { getDefaultStripeRole, getStripePersonRequirements } from './getStripePersonRequirements';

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
const directorsText = {
    title: $t('Wie zit er in het bestuur?'),
    description: $t('Stripe moet wettelijk weten wie je organisatie bestuurt.') + ' ' + privacy,
};
const { title, description } = {
    'one-person': {
        title: $t('Wie ben je?'),
        description: $t('Stripe moet wettelijk weten wie het geld ontvangt.') + ' ' + privacy,
    },
    'directors': directorsText,
    'only-directors': directorsText,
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
                person.isDirector && props.stakeholders !== 'only-directors' ? $t('Bestuurder') : null,
                person.isOwner ? $t('Eigenaar') : null,
            ];
    return [roles.filter(Boolean).join(' · '), person.email].filter(Boolean).join('\n');
}

function isComplete(person: StripePerson) {
    const { needsPhone, needsTitle } = getStripePersonRequirements(person, props.stakeholders);
    return !!(person.firstName && person.lastName && person.birthDay && person.email && person.address)
        && (!needsPhone || !!person.phone)
        && (!needsTitle || !!person.title);
}

/** Somebody always has to be the representative, also when an employee of the platform fills this in. */
function getDefaultRole() {
    return {
        ...getDefaultStripeRole(props.stakeholders),
        isRepresentative: !props.draft.persons.some(p => p.isRepresentative),
    };
}

async function addSuggestion(suggestion: StripePerson) {
    const person = suggestion.patch({ ...getDefaultRole() });
    // The form warns when somebody seems to live at the address of the organization
    const hasOrganizationAddress = organizationAddresses.some(a => person.address?.equals(a));
    if (person.isDirector && isComplete(person) && !hasOrganizationAddress) {
        savePerson(person);
        return;
    }
    await presentPerson(person, true);
}

async function addPerson() {
    const person = StripePerson.create(getDefaultRole());
    await presentPerson(person, true);
}

async function editPerson(person: StripePerson) {
    await presentPerson(person, false);
}

function savePerson(person: StripePerson) {
    const { draft } = props;
    const persons = draft.persons.some(p => p.id === person.id)
        ? draft.persons.map(p => p.id === person.id ? person : p)
        : [...draft.persons, person];

    // Stripe accepts only one representative. The previous one disappears without another role.
    draft.persons = persons
        .map(p => p.id !== person.id && person.isRepresentative ? p.patch({ isRepresentative: false }) : p)
        .filter(p => p.isRepresentative || p.isDirector || p.isOwner);
}

async function presentPerson(person: StripePerson, isNew: boolean) {
    const { draft, stakeholders } = props;
    await present({
        components: [
            AsyncComponent(() => import('./EditStripePersonView.vue'), {
                person,
                isNew,
                stakeholders,
                organizationAddresses,
                saveHandler: savePerson,
                deleteHandler: isNew || person.isRepresentative
                    ? null
                    : () => {
                            draft.persons = draft.persons.filter(p => p.id !== person.id);
                        },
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
