<template>
    <div class="st-view">
        <STNavigationBar title="Bewaartermijnen" />

        <main>
            <h1>Bewaartermijnen</h1>
            <p>
                Kies hoe lang gegevens bewaard blijven. Wat gewist wordt, kondigen we vooraf aan via e-mail. Een langere termijn geldt meteen, een kortere termijn vanaf het volgende plan.
                <a :href="$domains.getDocs('bewaartermijnen')" class="inline-link" target="_blank" rel="noopener">Meer info</a>
            </p>

            <STList class="illustration-list">
                <STListItem :selectable="true" data-testid="mock-open-plan" @click="open(MockPlanView, {})">
                    <template #left>
                        <span class="icon calendar" />
                    </template>
                    <h2 class="style-title-list">
                        Gewist vanaf 1 februari
                    </h2>
                    <p class="style-description-small">
                        1.240 gegevens worden gewist
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>

            <hr>
            <h2>Termijnen</h2>
            <STList>
                <STListItem v-for="row of rows" :key="row.id" :selectable="true" :data-testid="'mock-open-' + row.id" @click="row.open()">
                    <h3 class="style-title-list">
                        {{ row.name }}
                    </h3>
                    <p class="style-description-small">
                        {{ row.summary }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>

            <button style="display: none" type="button" data-testid="mock-open-registrations-platform" @click="present(MockRegistrationsView, { platform: true })" />
        </main>
    </div>
</template>

<script lang="ts" setup>
import { ComponentWithProperties, NavigationController, usePresent, useShow } from '@stamhoofd/browser-navigation';
import type { Component } from 'vue';

import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import MockMembersRetentionView from './MockMembersRetentionView.vue';
import MockAuditLogsView from './mock/MockAuditLogsView.vue';
import MockDocumentsView from './mock/MockDocumentsView.vue';
import MockOrdersView from './mock/MockOrdersView.vue';
import MockPlanView from './mock/MockPlanView.vue';
import MockRegistrationsView from './mock/MockRegistrationsView.vue';
import MockSingleTermView from './mock/MockSingleTermView.vue';

const presentView = usePresent();
const show = useShow();

async function present(component: Component, properties: Record<string, unknown>) {
    await presentView({
        components: [new ComponentWithProperties(NavigationController, { root: new ComponentWithProperties(component, properties) })],
        modalDisplayStyle: 'popup',
    });
}

async function open(component: Component, properties: Record<string, unknown>) {
    await show({ components: [new ComponentWithProperties(component, properties)] });
}

const rows = [
    { id: 'members', name: 'Leden', summary: 'Anonimiseren na 5 jaar · 2 gegevens sneller', open: () => present(MockMembersRetentionView, {}) },
    { id: 'registrations', name: 'Inschrijvingen', summary: 'Verwijderen na 10 jaar · 3 soorten sneller', open: () => present(MockRegistrationsView, {}) },
    { id: 'orders', name: 'Bestellingen', summary: 'Anonimiseren na 3 jaar', open: () => present(MockOrdersView, {}) },
    {
        id: 'payments',
        name: 'Betalingen, facturen en aanrekeningen',
        summary: 'Verwijderen na 10 jaar',
        open: () => present(MockSingleTermView, {
            title: 'Betalingen, facturen en aanrekeningen',
            description: 'Betalingen en aanrekeningen die aan elkaar gekoppeld zijn, worden samen verwijderd, met hun facturen. De termijn start op de laatste datum van dat geheel. Ook onbetaalde bedragen worden verwijderd. Facturen en kosten van Stamhoofd volgen de bewaartermijnen van Stamhoofd en kan je zelf niet instellen.',
            label: 'Verwijderen na',
            initialMonths: 120,
            warning: 'Je bent zelf verantwoordelijk voor je boekhouding. Bewaar deze gegevens zo lang als de wet vraagt, of exporteer ze eerst.',
            warningBelowMonths: 120,
        }),
    },
    { id: 'documents', name: 'Documenten', summary: 'Fiscale attesten 10 jaar · andere 10 jaar', open: () => present(MockDocumentsView, {}) },
    {
        id: 'emails',
        name: 'E-mails',
        summary: 'Verwijderen na 2 jaar',
        open: () => present(MockSingleTermView, {
            title: 'E-mails',
            description: 'Verstuurde e-mails worden verwijderd met hun ontvangers en bijlagen. Uitschrijvingen en bounces blijven bewaard.',
            label: 'Verwijderen na',
            initialMonths: 24,
        }),
    },
    { id: 'audit-logs', name: 'Logboek', summary: 'Verwijderen na 2 jaar · 3 soorten met een eigen termijn', open: () => present(MockAuditLogsView, {}) },
    {
        id: 'accounts',
        name: 'Accounts',
        summary: 'Verwijderen na 3 jaar',
        open: () => present(MockSingleTermView, {
            title: 'Accounts',
            description: 'De termijn start bij de laatste keer aanmelden. Accounts met beheerdersrechten, een gekoppeld lid of een openstaand bedrag blijven bewaard.',
            label: 'Verwijderen na',
            initialMonths: 36,
        }),
    },
];
</script>
