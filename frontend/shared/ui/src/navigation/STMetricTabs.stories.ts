import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STMetricTab from './STMetricTab.vue';
import STMetricTabs from './STMetricTabs.vue';

const meta = {
    title: 'Navigation/STMetricTabs',
    component: STMetricTabs,
    subcomponents: { STMetricTab },
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Totalen als tabs, boven een grafiek of lijst die het gekozen totaal toont. Zet beide samen in een `STCard`. Gebruik [STTabs](/docs/navigation-sttabs--docs) voor tabs zonder getal.',
                    '',
                    'Een `STMetricTab` toont een bedrag of aantal, met daarnaast een verschil (`trend` en `change`) of een ring (`progress`). Alle bedragen hebben dezelfde grootte: ze worden kleiner als er één niet past. In een smalle kaart staan de tabs per twee.',
                    '',
                    'Tab brengt de focus naar de geselecteerde tab. De pijltjes links en rechts, Home en End selecteren een andere tab.',
                    '',
                    '```vue',
                    '<STMetricTabs v-model="metric" label="Cijfers">',
                    '    <STMetricTab value="revenue" label="Omzet" amount="€ 1.640" trend="up" trend-label="Gestegen" change="12%" description="€ 1.464" />',
                    '    <STMetricTab value="scans" label="Gescand" amount="186" :progress="0.89" progress-label="89% gescand" />',
                    '</STMetricTabs>',
                    '```',
                ].join('\n'),
            },
        },
    },
    args: { modelValue: 'revenue', label: 'Cijfers' },
} satisfies Meta<typeof STMetricTabs<string>>;

export default meta;
type Story = StoryObj<typeof meta>;

const renderTabs = (tabs: string): Story['render'] => args => ({
    components: { STMetricTabs, STMetricTab },
    setup: () => ({ args, selected: ref(args.modelValue) }),
    template: `<STMetricTabs v-bind="args" v-model="selected">${tabs}</STMetricTabs>`,
});

export const Default: Story = {
    render: renderTabs(`
        <STMetricTab value="revenue" label="Omzet" amount="€ 1.640" description="€ 120 openstaand" />
        <STMetricTab value="orders" label="Bestellingen" amount="84" description="6 vandaag" />
        <STMetricTab value="items" label="Verkochte tickets" amount="209" :progress="0.69" progress-label="69% verkocht" description="91 beschikbaar" />
        <STMetricTab value="average" label="Per bestelling" amount="€ 19,52" description="2,5 artikels" />
    `),
};

/** Next to an earlier amount, which is below it. */
export const Comparison: Story = {
    render: renderTabs(`
        <STMetricTab value="revenue" label="Omzet" amount="€ 1.640" trend="up" trend-label="Gestegen" change="12%" description="€ 1.464" note="€ 120 openstaand" />
        <STMetricTab value="orders" label="Bestellingen" amount="84" trend="same" trend-label="Gelijk gebleven" description="84" />
        <STMetricTab value="items" label="Verkochte tickets" amount="209" trend="down" trend-label="Gedaald" change="5%" description="220" />
        <STMetricTab value="average" label="Per bestelling" amount="€ 19,52" trend="up" trend-label="Gestegen" description="€ 0" />
    `),
};

/** All amounts get smaller together when one of them does not fit. */
export const LongAmounts: Story = {
    render: renderTabs(`
        <STMetricTab value="revenue" label="Omzet" amount="€ 134.826" trend="up" trend-label="Gestegen" change="1694%" description="€ 7.515" />
        <STMetricTab value="orders" label="Bestellingen" amount="5.000" trend="up" trend-label="Gestegen" change="3233%" description="150" />
        <STMetricTab value="items" label="Verkochte artikels" amount="12.624" trend="up" trend-label="Gestegen" change="1703%" description="700" />
        <STMetricTab value="average" label="Per bestelling" amount="€ 26,97" trend="down" trend-label="Gedaald" change="46%" description="€ 50,10" />
        <STMetricTab value="scans" label="Gescand" amount="8.593" :progress="0.89" progress-label="89% gescand" description="van 9.650 tickets" />
    `),
};

/** The labels stay, with a placeholder for the amounts. */
export const Loading: Story = {
    args: { loading: true },
    render: renderTabs(`
        <STMetricTab value="revenue" label="Omzet" amount="€ 0" />
        <STMetricTab value="orders" label="Bestellingen" amount="0" />
        <STMetricTab value="items" label="Verkochte tickets" amount="0" />
        <STMetricTab value="average" label="Per bestelling" amount="€ 0" />
    `),
};
