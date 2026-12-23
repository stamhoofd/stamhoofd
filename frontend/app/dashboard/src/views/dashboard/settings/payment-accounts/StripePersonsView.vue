<template>
    <SaveView :title="title" :loading="saving" :save-text="$t('%16p')" save-icon-right="arrow-right" prefer-large-button @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>{{ description }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList>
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
            <STButtonBar>
                <STButton variant="text" icon="add" data-testid="add-person" @click="addPerson">
                    {{ stakeholders === 'directors' ? $t('Bestuurder toevoegen') : $t('Bestuurder of eigenaar toevoegen') }}
                </STButton>
            </STButtonBar>

            <STList>
                <STCheckboxListItem
                    v-model="draft.hasAllPersons"
                    :title="stakeholders === 'directors' ? $t('Dit zijn alle bestuurders') : $t('Dit zijn alle bestuurders en eigenaars')"
                    :description="$t('Laat dit uit als er nog iemand ontbreekt. Je vult die persoon dan aan bij Stripe.')"
                    data-testid="has-all-persons"
                />
            </STList>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { ref } from 'vue';

const props = defineProps<{
    draft: ConnectStripeBody;
    stakeholders: 'one-person' | 'directors' | 'directors-and-owners';
    nextHandler: () => Promise<void>;
}>();

const present = usePresent();
const errors = useErrors();
const saving = ref(false);

const privacy = $t('We geven deze gegevens enkel door aan Stripe en bewaren ze niet.');
const { title, description } = {
    'one-person': {
        title: $t('Wie ben je?'),
        description: $t('Stripe moet wettelijk weten wie het geld ontvangt.') + ' ' + privacy,
    },
    'directors': {
        title: $t('Wie zit er in het bestuur?'),
        description: $t('Stripe moet wettelijk weten wie de vereniging bestuurt.') + ' ' + privacy,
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
                person.isDirector ? $t('Bestuurder') : null,
                person.isOwner ? $t('Eigenaar') : null,
            ];
    return [roles.filter(Boolean).join(' · '), person.email].filter(Boolean).join('\n');
}

/** Of the others, we only need a name: Stripe asks them for the rest. */
function isComplete(person: StripePerson) {
    if (!person.firstName || !person.lastName) {
        return false;
    }
    return !person.isRepresentative || !!(person.birthDay && person.email && person.phone && person.address);
}

async function addPerson() {
    const person = StripePerson.create({ isDirector: props.stakeholders === 'directors' });
    await presentPerson(person, true);
}

async function editPerson(person: StripePerson) {
    await presentPerson(person, false);
}

async function presentPerson(person: StripePerson, isNew: boolean) {
    const { draft, stakeholders } = props;
    await present({
        components: [
            AsyncComponent(() => import('./EditStripePersonView.vue'), {
                person,
                isNew,
                stakeholders,
                saveHandler: (saved: StripePerson) => {
                    if (isNew) {
                        draft.persons.push(saved);
                    } else {
                        draft.persons = draft.persons.map(p => p.id === saved.id ? saved : p);
                    }
                    if (saved.isRepresentative) {
                        // Stripe accepts only one
                        draft.persons = draft.persons.map(p => p.id !== saved.id && p.isRepresentative ? p.patch({ isRepresentative: false }) : p);
                    }
                },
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
