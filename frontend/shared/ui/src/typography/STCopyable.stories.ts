import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STCopyable from './STCopyable.vue';

const meta = {
    title: 'Typography/STCopyable',
    component: STCopyable,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Tekst die je met één klik kopieert, zoals een telefoonnummer, een adres of een mededeling van een overschrijving. Vervangt `v-copyable` met de class `style-copyable`.',
                    '',
                    'STCopyable is een knop: je bereikt hem met Tab en kopieert met Enter of de spatiebalk. Na het kopiëren kleurt de tekst een seconde in de hoofdkleur en hoort een schermlezer “Gekopieerd naar klembord”. Zonder `value` kopieert hij de zichtbare tekst. Wie een deel van de tekst selecteert, kopieert niets met een klik.',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<span v-copyable class="style-copyable">{{ phone }}</span>',
                    '<span v-copyable="iban" class="style-copyable">{{ formattedIban }}</span>',
                    '',
                    '<!-- Nieuw -->',
                    '<STCopyable>{{ phone }}</STCopyable>',
                    '<STCopyable :value="iban">{{ formattedIban }}</STCopyable>',
                    '```',
                    '',
                    'In de apps toont `Copyable` uit `@stamhoofd/components` daarbovenop de tooltip van `v-copyable`. Plaats STCopyable niet in een rij die zelf een knop is.',
                ].join('\n'),
            },
        },
    },
    render: args => ({
        components: { STCopyable },
        setup: () => ({ args }),
        template: '<p class="style-description"><STCopyable v-bind="args">0470 12 34 56</STCopyable></p>',
    }),
} satisfies Meta<typeof STCopyable>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Standaard: Story = {};

export const AndereWaarde: Story = {
    render: () => ({
        components: { STCopyable },
        template: '<p class="style-description"><STCopyable value="BE68539007547034">BE68 5390 0754 7034</STCopyable></p>',
    }),
};

export const MeerdereRegels: Story = {
    render: () => ({
        components: { STCopyable },
        template: '<p class="style-description"><STCopyable>Kerkstraat 12<br>9000 Gent</STCopyable></p>',
    }),
};

export const InEenZin: Story = {
    render: () => ({
        components: { STCopyable },
        template: '<p class="style-description"><STCopyable>12 maart 2014</STCopyable> (12 jaar)</p>',
    }),
};

export const LangeTekst: Story = {
    render: () => ({
        components: { STCopyable },
        template: '<p class="style-description" style="max-width: 260px"><STCopyable>Gelieve het bedrag over te schrijven met de gestructureerde mededeling die je per e-mail ontving</STCopyable></p>',
    }),
};
