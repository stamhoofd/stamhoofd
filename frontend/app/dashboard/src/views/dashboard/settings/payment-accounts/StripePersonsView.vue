<template>
    <SaveView :title="title" :loading="saving" :disabled="!canContinue" :action="{ type: 'next' }" @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>{{ description }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STMessageBox v-if="isFilledIn && persons.length" data-testid="registered-directors">
            {{ $t('We hebben de bestuurders uit de KBO ingevuld. Kijk na of ze nog kloppen.') }}
        </STMessageBox>

        <STList v-if="persons.length">
            <STListItem v-for="person of persons" :key="person.id" data-testid="stripe-person">
                <STListItemTitle :title="person.name || $t('%CL')" :level="2" />
                <STSecondaryText v-if="getDescription(person)" :label="getDescription(person)" />

                <template #right>
                    <STButton variant="icon" icon="edit" :label="$t('%aJ6')" @click="editPerson(person)" />
                </template>
                <template v-if="!isComplete(person)" #footer>
                    <STMessageBox variant="warning" size="small">
                        {{ $t('%aQS') }}
                        <template #button>
                            <STButton variant="outline" size="small" icon="edit" data-testid="complete-person" @click="editPerson(person)">
                                {{ $t('%aNO') }}
                            </STButton>
                        </template>
                    </STMessageBox>
                </template>
            </STListItem>
        </STList>

        <STMessageBox v-if="persons.length && !hasDirector" variant="warning" data-testid="missing-director">
            {{ $t('%aNF') }}
        </STMessageBox>

        <STMessageBox v-else-if="persons.length && !hasOwner" data-testid="missing-owner">
            {{ $t('%aSz') }}
        </STMessageBox>

        <STCard v-if="visibleSuggestions.length" :title="$t('%aQU')" title-position="above">
            <STList>
                <STListItem v-for="person of visibleSuggestions" :key="person.id" data-testid="stripe-person-suggestion">
                    <STListItemTitle :title="person.name || $t('%CL')" />
                    <STSecondaryText v-if="person.email" :label="person.email" />
                    <template #right>
                        <STButton variant="outline" size="small" icon="add" @click="addSuggestion(person)">
                            {{ $t('%SN') }}
                        </STButton>
                    </template>
                </STListItem>
            </STList>
        </STCard>

        <template v-if="stakeholders !== 'one-person'" #toolbar>
            <STButton variant="secondary" width="full" icon="add" data-testid="add-person" @click="addPerson">
                {{ stakeholders === 'directors-and-owners' ? $t('%aI5') : $t('%aOh') }}
            </STButton>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { usePresent } from '@stamhoofd/browser-navigation';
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
import STCard from '@stamhoofd/ui/layout/STCard.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref } from 'vue';
import { hasStripePersonDetails, isSameName, isStripeStakeholder } from './getStripePersonSuggestions';
import { useStripeOnboardingStep } from './useStripeOnboarding';

const props = defineProps<{
    draft: ConnectStripeBody;
    company: Company;
    stakeholders: CompanyStakeholders;
    suggestions: StripePerson[];
    /** We just added the directors of the company register (KBO). */
    isFilledIn: boolean;
    nextHandler: () => Promise<void>;
}>();

const present = usePresent();
const errors = useErrors();
const saving = ref(false);
const organization = useRequiredOrganization();
const organizationAddresses = [organization.value.address, props.company.address].filter(a => a !== null);
/** The draft also has a representative who isn't a director, and the owners from before a change of the legal form. */
const persons = computed(() => props.draft.persons.filter(p => isStripeStakeholder(p, props.stakeholders)));
const visibleSuggestions = computed(() => props.suggestions
    // A director can have another account with the same name
    .filter(s => !persons.value.some(p => p.id === s.id || isSameName(p, s)))
    // Keep what was already filled in for a representative
    .map(s => props.draft.persons.find(p => p.id === s.id)?.patch({ title: s.title }) ?? s));

const privacy = $t('%aRC');
const { title, description } = {
    'one-person': {
        title: $t('%aSC'),
        description: $t('%aOj') + ' ' + privacy,
    },
    'directors': {
        title: $t('%aOR'),
        description: $t('%aPc') + ' ' + privacy,
    },
    'directors-and-owners': {
        title: $t('%aPr'),
        description: $t('%aJ5') + ' ' + privacy,
    },
}[props.stakeholders];

function getDescription(person: StripePerson) {
    const roles = props.stakeholders === 'one-person' ? [] : [person.title, props.stakeholders === 'directors-and-owners' && person.isOwner ? $t('%aOS') : null];
    return [roles.filter(Boolean).join(' · '), person.email].filter(Boolean).join('\n');
}

/** Stripe only requires the phone number of the representative, which we ask in the next step. */
function isComplete(person: StripePerson) {
    return hasStripePersonDetails(person) && (!person.isRepresentative || !!person.phone);
}

const hasDirector = computed(() => props.stakeholders === 'one-person' || persons.value.some(p => p.title !== null));
/** A company doesn't always have an owner of 25%, so this doesn't block. */
const hasOwner = computed(() => props.stakeholders !== 'directors-and-owners' || persons.value.some(p => p.isOwner));
const canContinue = computed(() => persons.value.length > 0 && hasDirector.value && persons.value.every(isComplete));

async function addSuggestion(person: StripePerson) {
    // The form warns when somebody seems to live at the address of the organization, and asks who owns a company
    const hasOrganizationAddress = organizationAddresses.some(a => person.address?.equals(a));
    if (props.stakeholders === 'directors' && isComplete(person) && !hasOrganizationAddress) {
        savePerson(person);
        return;
    }
    await presentPerson(person, true);
}

async function addPerson() {
    const person = StripePerson.create({ title: $t('%aOh') });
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

// The representative is part of the same step, so the progress can't open the next one from here
useStripeOnboardingStep('persons');

async function goNext() {
    if (saving.value) {
        return;
    }
    errors.errorBox = null;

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
