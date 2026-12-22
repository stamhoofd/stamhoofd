import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STButton from '../actions/STButton.vue';
import STCard from '../layout/STCard.vue';
import STEmptyState from './STEmptyState.vue';

const components: Record<string, any> = { STEmptyState, STButton, STCard };

const meta = {
    title: 'Feedback/STEmptyState',
    component: STEmptyState,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Legt uit dat een lijst leeg is en biedt de actie aan die de lijst vult. Zet de knop in het `actions`-slot. De component heeft geen kader: zet ze in een `STCard` waar een kaart past.',
                    '',
                    'Vervangt `EmptyStateCard` uit `@stamhoofd/components`. De knoppen stonden daar in het standaardslot.',
                ].join('\n'),
            },
        },
    },
    args: {
        icon: 'basket',
        title: 'Nog geen artikels',
        description: 'Voeg artikels toe aan deze bestelling.',
    },
} satisfies Meta<typeof STEmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STEmptyState v-bind="args">
                <template #actions><STButton variant="text" icon="add">Artikel toevoegen</STButton></template>
            </STEmptyState>`,
    }),
};

export const TitleOnly: Story = {
    args: { icon: 'text-style', title: 'Nog geen vragen', description: '' },
};

export const InCard: Story = {
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STCard>
                <STEmptyState v-bind="args">
                    <template #actions><STButton variant="text" icon="add">Artikel toevoegen</STButton></template>
                </STEmptyState>
            </STCard>`,
    }),
};

/** A long description wraps at 420 px, and several buttons wrap below each other. */
export const LongContent: Story = {
    args: {
        description: 'Voeg artikels toe aan deze bestelling. Je kan de bestelling pas opslaan als er minstens één artikel in zit, en je kan de artikels nadien nog aanpassen.',
    },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STEmptyState v-bind="args">
                <template #actions>
                    <STButton variant="text" icon="add">Artikel toevoegen</STButton>
                    <STButton variant="text" icon="copy">Artikels kopiëren uit een andere bestelling</STButton>
                </template>
            </STEmptyState>`,
    }),
};

export const Phone: Story = {
    globals: { viewport: { value: 'phone', isRotated: false } },
    args: LongContent.args,
    render: LongContent.render,
};
