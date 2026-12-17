import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STListItemSkeleton from './STListItemSkeleton.vue';

const meta = {
    title: 'Layout/STListItemSkeleton',
    component: STListItemSkeleton,
    tags: ['autodocs'],
    argTypes: { details: { control: 'radio', options: [0, 1, 2] } },
    parameters: {
        docs: {
            description: {
                component: 'Vervangt een volledige STListItem tijdens het laden. Geef de lijst aria-busy en kies met details hoeveel tekstregels je onder de titel verwacht. Zie Laden en scrollen voor een volledige lijst.',
            },
        },
    },
} satisfies Meta<typeof STListItemSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Standaard: Story = {};
export const AlleenTitel: Story = { args: { details: 0 } };
export const TweeRegels: Story = { args: { details: 2 } };
