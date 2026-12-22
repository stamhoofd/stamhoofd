import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STThumbnail from '../typography/STThumbnail.vue';
import STGrid from './STGrid.vue';
import STGridItem from './STGridItem.vue';

const components: Record<string, any> = { STGrid, STGridItem, STThumbnail };

const rows = [
    { icon: 'membership-filled', title: 'Inschrijving Kapoenen', description: 'Werkjaar 2026 - 2027', count: 1, price: '€ 45,00' },
    { icon: 'basket', title: 'Spaghetti-avond: volwassene met een erg lange omschrijving van het artikel', description: 'Bestelling #152', count: 3, price: '€ 36,00' },
    { icon: 'box', title: 'Administratiekost', description: 'Eenmalig', count: 1, price: '€ 2,50' },
];

const meta = {
    title: 'Layout/STGrid',
    component: STGrid,
    subcomponents: { STGridItem },
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een lijst waarvan de kolommen over alle rijen uitgelijnd zijn, zoals de items van een betaling met hun aantal en prijs. Elke rij is een `STGridItem` met de slots `left`, `default`, `middleRight` en `right`. Gebruik `STList` voor rijen zonder uitgelijnde kolommen.',
                    '',
                    'Verhuisd uit `@stamhoofd/components`. De varianten zijn nog klassen op `STGridItem`: `price-grid` lijnt de twee rechtse kolommen rechts uit, `header` maakt de tekst vet, `right-stack` centreert de rechtse kolommen verticaal en `no-border` verbergt de lijn. `split` op `STGrid` geeft de rechtse kolom evenveel ruimte als de middelste.',
                ].join('\n'),
            },
        },
    },
    decorators: [
        // The grid runs to the edge of the view, like STList
        () => ({ template: '<div style="--st-horizontal-padding: 20px; padding: 0 20px"><story /></div>' }),
    ],
} satisfies Meta<typeof STGrid>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PriceGrid: Story = {
    render: () => ({
        components,
        setup: () => ({ rows }),
        template: `
            <STGrid>
                <STGridItem class="header price-grid">
                    Omschrijving
                    <template #middleRight>Aantal</template>
                    <template #right>Prijs</template>
                </STGridItem>
                <STGridItem v-for="row of rows" :key="row.title" class="price-grid">
                    <template #left><STThumbnail :icon="row.icon" variant="gray" size="large" :count="row.count > 1 ? row.count : null" /></template>
                    <h3 class="style-title-list">{{ row.title }}</h3>
                    <p class="style-description-small">{{ row.description }}</p>
                    <template #middleRight><p class="style-price-base">{{ row.count }} x</p></template>
                    <template #right><p class="style-price-base">{{ row.price }}</p></template>
                </STGridItem>
            </STGrid>`,
    }),
};

/** A selectable row is a button: it shows a hover and pressed state, and a focus ring with the keyboard. */
export const Selectable: Story = {
    render: () => ({
        components,
        setup: () => ({ rows }),
        template: `
            <STGrid>
                <STGridItem v-for="row of rows" :key="row.title" :selectable="true" class="price-grid">
                    <template #left><STThumbnail :icon="row.icon" variant="gray" size="large" /></template>
                    <h3 class="style-title-list">{{ row.title }}</h3>
                    <p class="style-description-small">{{ row.description }}</p>
                    <template #right><p class="style-price-base">{{ row.price }}</p></template>
                </STGridItem>
            </STGrid>`,
    }),
};

export const Phone: Story = {
    globals: { viewport: { value: 'phone', isRotated: false } },
    render: PriceGrid.render,
};
