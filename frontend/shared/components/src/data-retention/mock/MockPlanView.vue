<template>
    <div class="st-view">
        <STNavigationBar title="Plan" />
        <main>
            <h1>Binnenkort gewist</h1>

            <p>Dit plan is vastgelegd op 1 januari en wordt uitgevoerd vanaf 1 februari. Er wordt nooit meer gewist dan wat in dit plan staat.</p>

            <p class="style-description">Na het vastleggen kan het zijn dat sommige gegevens toch niet meer gewist worden, bijvoorbeeld door een verlengde termijn of een nieuwe inschrijving. Herbereken het overzicht om te zien wat nu nog gewist wordt. Gegevens die erbij komen, staan ten vroegste in het plan van volgende maand.</p>
            <p class="style-button-bar">
                <button class="button text" type="button">
                    <span class="icon sync" />
                    <span>Overzicht herberekenen</span>
                </button>
            </p>
            <p class="style-description-small">
                Laatst herberekend op 12 januari om 14:32.
            </p>

            <hr>
            <h2>Wordt gewist vanaf 1 februari</h2>

            <STList>
                <STListItem v-for="item of items" :key="item.id" :selectable="true" :data-testid="'mock-plan-' + item.id" @click="openDetail(item.name)">
                    <h3 class="style-title-list">
                        {{ item.name }}
                    </h3>
                    <p v-if="item.description" class="style-description-small">
                        {{ item.description }}
                    </p>
                    <template #right>
                        <span class="style-description-small">{{ item.count }}</span>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>

            <hr>
            <h2>Niet meer gewist</h2>
            <p>Dit stond in het plan, maar wordt niet gewist door een wijziging nadat het plan vastgelegd werd.</p>
            <STList>
                <STListItem v-for="item of cancelled" :key="item.id" :selectable="true" @click="openDetail(item.name)">
                    <h3 class="style-title-list">
                        {{ item.name }}
                    </h3>
                    <template #right>
                        <span class="style-description-small">{{ item.count }}</span>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>

            <hr>
            <h2>Blijft voorlopig bewaard</h2>
            <p>De termijn was al verstreken toen het plan vastgelegd werd, maar er was nog een reden om te bewaren. Dit staat niet in het plan.</p>
            <STList>
                <STListItem v-for="item of held" :key="item.id" :selectable="true" @click="openDetail(item.name)">
                    <h3 class="style-title-list">
                        {{ item.name }}
                    </h3>
                    <template #right>
                        <span class="style-description-small">{{ item.count }}</span>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { useShow } from '@stamhoofd/browser-navigation';

import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import { getMockPlanMembersTable } from './MockPlanMembersTable';

const show = useShow();

const items = [
    { id: 'anonymize', name: 'Leden anonimiseren', description: null, count: 12 },
    { id: 'nrn', name: 'Rijksregisternummers wissen', description: 'Termijn verkort naar 2 jaar', count: 34 },
    { id: 'registrations', name: 'Inschrijvingen verwijderen', description: null, count: 210 },
    { id: 'answers', name: 'Antwoorden op verwijderde vragen wissen', description: '3 vragen', count: 120 },
    { id: 'orders', name: 'Bestellingen anonimiseren', description: null, count: 88 },
    { id: 'emails', name: 'E-mails verwijderen', description: null, count: 56 },
];

const cancelled = [
    { id: 'term', name: 'Termijn verlengd', count: 8 },
    { id: 'registered', name: 'Recentere inschrijving of bestelling', count: 5 },
    { id: 'hold', name: 'Intussen een reden om te bewaren', count: 2 },
    { id: 'deleted', name: 'Intussen manueel verwijderd', count: 1 },
];

const held = [
    { id: 'balance', name: 'Leden met een openstaand bedrag', count: 3 },
    { id: 'responsibility', name: 'Leden met een actieve functie', count: 1 },
];

async function openDetail(title: string) {
    await show({ components: [getMockPlanMembersTable(title)] });
}
</script>
