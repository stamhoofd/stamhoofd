import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STSkeleton from './STSkeleton.vue';

const meta = {
    title: 'Feedback/STSkeleton',
    component: STSkeleton,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Plaatshouder voor tekst die nog laadt. Vervangt `<span class="style-placeholder-skeleton" />`.',
                    '',
                    'De plaatshouder is 50 px breed en even hoog als de tekst errond (1em). De ouder past de afmetingen aan met `--st-skeleton-width` en `--st-skeleton-height`, bijvoorbeeld via een eigen class op de component. Hij is verborgen voor schermlezers: zet `aria-busy` op het deel van de pagina dat laadt. Bij `prefers-reduced-motion` beweegt de glans niet.',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<span v-if="count === null" class="style-placeholder-skeleton" />',
                    '',
                    '<!-- Nieuw -->',
                    '<STSkeleton v-if="count === null" />',
                    '```',
                    '',
                    'Gebruik `STTableRowSkeleton` voor een volledige rij van een lijst.',
                ].join('\n'),
            },
        },
    },
} satisfies Meta<typeof STSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Standaard: Story = {};

export const InTekst: Story = {
    render: () => ({
        components: { STSkeleton },
        template: `
            <div aria-busy="true" style="display: grid; gap: 10px">
                <p class="style-description">Aantal leden: <STSkeleton /></p>
                <p class="style-title-list">Totaal: <STSkeleton /></p>
                <p class="style-price-big"><STSkeleton /></p>
            </div>`,
    }),
};

export const EigenAfmetingen: Story = {
    render: () => ({
        components: { STSkeleton },
        template: `
            <div aria-busy="true" style="display: grid; gap: 10px; font-size: 14px">
                <STSkeleton style="--st-skeleton-width: 180px" />
                <STSkeleton style="--st-skeleton-width: 60%; --st-skeleton-height: 12px" />
                <STSkeleton style="--st-skeleton-width: 40%; --st-skeleton-height: 12px" />
            </div>`,
    }),
};
