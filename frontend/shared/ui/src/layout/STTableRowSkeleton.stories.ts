import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STList from './STList.vue';
import STTableRowSkeleton from './STTableRowSkeleton.vue';

const meta = {
    title: 'Layout/STTableRowSkeleton',
    component: STTableRowSkeleton,
    tags: ['autodocs'],
    argTypes: { details: { control: 'radio', options: [0, 1, 2] } },
    parameters: {
        docs: {
            description: {
                component: 'Vervangt een volledige STTableRow tijdens het laden. Geef de lijst aria-busy en kies met details hoeveel tekstregels je onder de titel verwacht.',
            },
        },
    },
} satisfies Meta<typeof STTableRowSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Standaard: Story = {};
export const AlleenTitel: Story = { args: { details: 0 } };
export const TweeRegels: Story = { args: { details: 2 } };
export const MetFoto: Story = { args: { thumbnail: 'circle' } };
export const MetLogo: Story = { args: { thumbnail: 'square' } };

/** Several rows of a list that is loading. */
export const Lijst: Story = {
    render: args => ({
        components: { STList, STTableRowSkeleton },
        setup: () => ({ args }),
        template: `
            <STList aria-busy="true" style="margin: 0">
                <STTableRowSkeleton v-for="index in 5" :key="index" v-bind="args" />
            </STList>
        `,
    }),
};
