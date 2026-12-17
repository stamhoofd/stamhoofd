import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STIconButton from './STIconButton.vue';

const meta = {
    title: 'Actions/STIconButton',
    component: STIconButton,
    tags: ['autodocs'],
    args: { icon: 'more', label: 'Meer acties' },
} satisfies Meta<typeof STIconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Disabled: Story = { args: { disabled: true } };
