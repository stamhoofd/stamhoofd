import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { expect, within } from 'storybook/test';
import { computed, ref } from 'vue';
import STFilterButton from '#actions/STFilterButton.vue';
import STSearchBar from '#inputs/STSearchBar.vue';
import STListItemDetail from '#typography/STListItemDetail.vue';
import STTag from '#typography/STTag.vue';
import STTitle from '#typography/STTitle.vue';
import STGroupHeader from './STGroupHeader.vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STListItemColumns from './STListItemColumns.vue';
import STListItemSummary from './STListItemSummary.vue';
import STView from './STView.vue';

const members = [
    ['Lotte Peeters', 'Kapoenen', '8 jaar', '€ 0,00'],
    ['Jan De Smet', 'Welpen', '10 jaar', '€ 45,00'],
    ['Sofie Maes', 'Welpen', '9 jaar', '€ 0,00'],
    ['Pieter Vermeulen', 'Jongverkenners', '12 jaar', '€ 0,00'],
    ['An Lambrechts', 'Jongverkenners', '13 jaar', '€ 45,00'],
    ['Tom Claes', 'Verkenners', '15 jaar', '€ 0,00'],
] as const;

const orders = [
    {
        name: 'Lotte Peeters', number: '#1047', total: '€ 42,00',
        lines: '2× Spaghetti · Volwassene\n1× Spaghetti · Kind\n2× Dessertbuffet',
        time: 'za 14 dec, 18:00 – 18:30',
    },
    {
        name: 'Jan De Smet', number: '#1046', total: '€ 12,00', warning: 'Niet betaald',
        lines: '1× Spaghetti · Vegetarisch',
        time: 'za 14 dec, 19:30 – 20:00',
    },
    {
        name: 'Familie Janssens-Verbruggen', number: '#1045', total: '€ 134,00',
        lines: '4× Spaghetti · Volwassene\n3× Spaghetti · Kind\n1× Spaghetti · Vegetarisch\n+ 2 andere artikels',
        note: 'We komen met acht personen, graag één lange tafel. Eén van de kinderen heeft een notenallergie.',
        time: 'za 14 dec, 18:00 – 18:30',
    },
];

const meta = {
    title: 'Layout/Mobiele tabelrijen',
    parameters: { layout: 'fullscreen' },
    globals: { viewport: { value: 'phone', isRotated: false } },
    decorators: [() => ({ template: '<div style="height: 100vh; display: grid;"><story /></div>' })],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Automatisch: Story = {
    render: () => ({
        components: { STView, STTitle, STSearchBar, STFilterButton, STList, STListItem, STListItemColumns },
        setup() {
            const query = ref('');
            const outstanding = ref(false);
            const rows = computed(() => members.filter(row => (!outstanding.value || row[3] !== '€ 0,00') && row[0].toLowerCase().includes(query.value.toLowerCase())));
            return { query, outstanding, rows };
        },
        template: `
            <STView width="full">
                <template #title><STTitle>Leden<template #suffix>{{ rows.length }}</template></STTitle></template>
                <STSearchBar v-model="query">
                    <STFilterButton :active="outstanding" :aria-pressed="outstanding" title="Alleen openstaand saldo" @click="outstanding = !outstanding" />
                </STSearchBar>
                <STList style="--st-list-padding-top: 15px; --st-list-padding-bottom: calc(17px - var(--border-width-thin, 1px))">
                    <STListItem v-for="row in rows" :key="row[0]">
                        <STListItemColumns :columns="row" />
                    </STListItem>
                </STList>
            </STView>`,
    }),
    play: async ({ canvasElement, userEvent }) => {
        const canvas = within(canvasElement);
        const filter = canvas.getByTitle('Alleen openstaand saldo');
        await userEvent.click(filter);
        await expect(canvas.getAllByRole('article')).toHaveLength(2);
        await userEvent.click(filter);
        const rows = canvas.getAllByRole('article');
        await expect(rows).toHaveLength(members.length);
        await expect(rows[1]!.getBoundingClientRect().top - rows[0]!.getBoundingClientRect().top).toBe(108);
    },
};

export const EigenRij: Story = {
    render: () => ({
        components: { STView, STTitle, STSearchBar, STFilterButton, STGroupHeader, STList, STListItem, STListItemSummary, STListItemDetail, STTag },
        setup() {
            const query = ref('');
            const outstanding = ref(false);
            const rows = computed(() => orders.filter(row => (!outstanding.value || row.warning) && row.name.toLowerCase().includes(query.value.toLowerCase())));
            return { query, outstanding, rows, expanded: ref(true) };
        },
        template: `
            <STView width="full">
                <template #title><STTitle>Bestellingen<template #suffix>{{ rows.length }}</template></STTitle></template>
                <STSearchBar v-model="query">
                    <STFilterButton :active="outstanding" :aria-pressed="outstanding" title="Alleen onbetaalde bestellingen" @click="outstanding = !outstanding" />
                </STSearchBar>
                <STGroupHeader v-if="rows.length" v-model:expanded="expanded" style="margin-top: 10px" label="Nieuw" icon="new" variant="primary" :count="rows.length" />
                <STList v-if="expanded">
                    <STListItem v-for="row in rows" :key="row.number">
                        <STListItemSummary :title="row.name" :suffix="row.number" :value="row.total">
                            <template v-if="row.warning" #right>
                                <STListItemDetail icon="warning" variant="warning" :label="row.warning" />
                            </template>
                            <STListItemDetail :label="row.lines" />
                            <STListItemDetail v-if="row.note" icon="feedback-line" :label="row.note" />
                            <template #footer><STTag icon="date-time" :label="row.time" /></template>
                        </STListItemSummary>
                    </STListItem>
                </STList>
            </STView>`,
    }),
    play: async ({ canvasElement, userEvent }) => {
        const canvas = within(canvasElement);
        const group = canvas.getByRole('button', { name: /Nieuw/ });
        await userEvent.click(group);
        await expect(canvas.queryByRole('article')).not.toBeInTheDocument();
        await userEvent.click(group);
        const rows = canvas.getAllByRole('article');
        await expect(rows).toHaveLength(orders.length);
        const unpaid = within(rows[1]!);
        for (const label of ['Jan De Smet', '#1046', '€ 12,00', 'Niet betaald', '1× Spaghetti · Vegetarisch', 'za 14 dec, 19:30 – 20:00']) {
            await expect(unpaid.getByText(label)).toBeVisible();
        }
        const family = within(rows[2]!);
        await expect(family.getByText(/\+ 2 andere artikels/)).toBeVisible();
        await expect(family.getByText(/Eén van de kinderen heeft een notenallergie/)).toBeVisible();
    },
};
