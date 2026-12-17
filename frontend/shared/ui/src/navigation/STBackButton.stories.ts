import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STBackButton from './STBackButton.vue';

/** Shows an arrow on iOS and Android and a text button on the web: use the Platform toolbar button to compare. */
const meta = {
    title: 'Navigation/STBackButton',
    component: STBackButton,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
    },
} satisfies Meta<typeof STBackButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const CustomText: Story = {
    render: () => ({
        components: { STBackButton },
        template: '<STBackButton>Leden</STBackButton>',
    }),
};
