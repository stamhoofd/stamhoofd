import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STButton from '../actions/STButton.vue';
import STIcon from '../typography/STIcon.vue';
import STTabs from './STTabs.vue';

const years = ['Alle', '2027', '2026', '2025', '2024', '2023', '2022', '2021', '2020', '2019', '2018', '2017', '2016', '2015', '2014'];

const meta = {
    title: 'Navigation/STTabs',
    component: STTabs,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STTabs om te wisselen tussen weergaven van dezelfde inhoud waarvan het aantal kan groeien, zoals werkjaren, groepen of werkbladen. De tabs scrollen horizontaal als ze niet passen. Gebruik STSegmentedControl voor een vaste keuze uit twee tot vier korte opties.',
                    '',
                    'De balk en zijn lijn lopen door tot de rand van de view, zoals STList. De ouder bepaalt de verticale afstand.',
                    '',
                    'Tab brengt de focus naar de geselecteerde tab. De pijltjes links en rechts, Home en End selecteren een andere tab.',
                    '',
                    '### Migratie van `ScrollableSegmentedControl`',
                    '',
                    '`ScrollableSegmentedControl` uit `@stamhoofd/components` blijft werken en voegt de oude marges toe. In nieuwe views:',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<ScrollableSegmentedControl v-model="year" :items="years" :labels="yearLabels" />',
                    '',
                    '<!-- Nieuw -->',
                    '<STTabs v-model="year" :items="years" :labels="yearLabels" />',
                    '```',
                    '',
                    'Het slot `item` is vervangen door `suffix`: de tekst komt altijd uit `labels`, het slot toont alleen wat erna komt.',
                ].join('\n'),
            },
        },
    },
    args: { items: ['Inschrijvingen', 'Activiteiten', 'Wachtlijst'], modelValue: 'Inschrijvingen' },
    render: args => ({
        components: { STTabs },
        setup: () => ({ args, selection: ref(args.modelValue) }),
        template: '<STTabs v-bind="args" v-model="selection" />',
    }),
} satisfies Meta<typeof STTabs<string>>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** The tabs scroll horizontally. A selected tab outside the visible part scrolls to the center. */
export const ManyTabs: Story = {
    args: { items: years, modelValue: '2026' },
};

export const Icons: Story = {
    args: {
        items: ['overview', 'general', 'prices', 'questions'],
        modelValue: 'general',
        labels: ['Overzicht', 'Algemeen', 'Tarieven', 'Vragenlijsten'],
        icons: [null, 'settings', 'bank', 'file-filled'],
    },
};

/** A long label is cut off at 200 px, or 30% of the window when that is wider. */
export const LongLabels: Story = {
    args: {
        items: [
            'Scouts en Gidsen Sint-Martinus Demovoorbeeldgemeente',
            'Koninklijke Harmonie De Verenigde Vrienden van het Voorbeeld',
            'Jeugdhuis',
        ],
        modelValue: 'Jeugdhuis',
    },
};

/** The suffix slot shows an icon after the text of some tabs. */
export const Suffix: Story = {
    args: { items: ['Leden', 'Ouders', 'Noodcontacten'], modelValue: 'Leden' },
    render: args => ({
        components: { STTabs, STIcon },
        setup: () => ({ args, selection: ref(args.modelValue) }),
        template: `
            <STTabs v-bind="args" v-model="selection">
                <template #suffix="{ item }">
                    <STIcon v-if="item === 'Noodcontacten'" name="disabled" size="medium" label="Geen kolommen geselecteerd" />
                </template>
            </STTabs>`,
    }),
};

/** The right slot sits at the end of the bar and scrolls along with the tabs. */
export const Right: Story = {
    args: { items: ['Scouts Demo', 'Activiteiten'], modelValue: 'Scouts Demo' },
    render: args => ({
        components: { STTabs, STButton },
        setup: () => ({ args, selection: ref(args.modelValue) }),
        template: `
            <STTabs v-bind="args" v-model="selection">
                <template #right>
                    <STButton variant="icon" icon="add" label="Andere groep zoeken" />
                </template>
            </STTabs>`,
    }),
};

export const SingleTab: Story = {
    args: { items: ['Inschrijvingen'], modelValue: 'Inschrijvingen' },
};

/** No tab is selected when the value is not one of the items. */
export const NoSelection: Story = {
    args: { items: ['Inschrijvingen', 'Activiteiten'], modelValue: 'Onbekend' },
};
