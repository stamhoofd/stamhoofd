import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STFilterButton from './STFilterButton.vue';

/** The text hides on small screens. Usually placed in an STSearchBar. */
const meta = {
    title: 'Actions/STFilterButton',
    component: STFilterButton,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
    },
    args: {
        active: false,
    },
} satisfies Meta<typeof STFilterButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Small: Story = {
    args: { size: 'small' },
};

export const Active: Story = {
    args: {
        active: true,
    },
};

export const Weergave: Story = {
    args: { label: 'Weergave', icon: 'sliders', active: true, activeDescription: 'Groepering actief' },
};
