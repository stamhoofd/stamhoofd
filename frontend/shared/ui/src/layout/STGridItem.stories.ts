import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STThumbnail from '../typography/STThumbnail.vue';
import STGrid from './STGrid.vue';
import STGridItem from './STGridItem.vue';

const components: Record<string, any> = { STGrid, STGridItem, STThumbnail };

const meta = {
    title: 'Layout/STGridItem',
    component: STGridItem,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Een rij van een `STGrid`. Alleen de kolommen met een slot krijgen inhoud; de kolommen zelf blijven over alle rijen uitgelijnd. Zie `STGrid` voor de klassen van de varianten.',
            },
        },
    },
    decorators: [
        // The grid runs to the edge of the view, like STList
        () => ({ template: '<div style="--st-horizontal-padding: 20px; padding: 0 20px"><story /></div>' }),
    ],
    args: { selectable: false, disabled: false },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STGrid>
                <STGridItem v-bind="args" class="price-grid">
                    <template #left><STThumbnail icon="membership-filled" variant="gray" size="large" /></template>
                    <h3 class="style-title-list">Inschrijving Kapoenen</h3>
                    <p class="style-description-small">Werkjaar 2026 - 2027</p>
                    <template #middleRight><p class="style-price-base">1 x</p></template>
                    <template #right><p class="style-price-base">€ 45,00</p></template>
                </STGridItem>
                <STGridItem v-bind="args" class="price-grid">
                    <template #left><STThumbnail icon="box" variant="gray" size="large" /></template>
                    <h3 class="style-title-list">Administratiekost</h3>
                    <p class="style-description-small">Eenmalig</p>
                    <template #middleRight><p class="style-price-base">1 x</p></template>
                    <template #right><p class="style-price-base">€ 2,50</p></template>
                </STGridItem>
            </STGrid>`,
    }),
} satisfies Meta<typeof STGridItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** A selectable row is a button: it shows a hover and pressed state, and a focus ring with the keyboard. */
export const Selectable: Story = {
    args: { selectable: true },
};

/** An arrow for rows that open a next view. */
export const Arrow: Story = {
    args: { selectable: true, showArrow: true },
};

/** A disabled row is no button, so it cannot be clicked or focused. */
export const Disabled: Story = {
    args: { selectable: true, disabled: true },
};

/** Only the columns with a slot get content. */
export const TitleOnly: Story = {
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STGrid>
                <STGridItem v-bind="args">
                    <h3 class="style-title-list">Inschrijving Kapoenen</h3>
                </STGridItem>
                <STGridItem v-bind="args">
                    <h3 class="style-title-list">Administratiekost</h3>
                    <template #right><p class="style-price-base">€ 2,50</p></template>
                </STGridItem>
            </STGrid>`,
    }),
};
