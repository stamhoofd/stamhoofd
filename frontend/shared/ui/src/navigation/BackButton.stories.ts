import type { Meta, StoryObj } from '@storybook/vue3-vite';
import BackButton from './BackButton.vue';

/** Shows an arrow on iOS and Android and a text button on the web: use the Platform toolbar button to compare. */
const meta = {
    title: 'Navigation/BackButton',
    component: BackButton,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
    },
} satisfies Meta<typeof BackButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const CustomText: Story = {
    render: () => ({
        components: { BackButton },
        template: '<BackButton>Leden</BackButton>',
    }),
};
