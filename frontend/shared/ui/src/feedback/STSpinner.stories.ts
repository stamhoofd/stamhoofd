import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STSpinner from './STSpinner.vue';

/** Moved from `Spinner` in `@stamhoofd/components`. Pass the legacy `inline`, `center` or `gray` class for those looks. */
const meta = {
    title: 'Feedback/STSpinner',
    component: STSpinner,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
} satisfies Meta<typeof STSpinner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Small: Story = {
    args: { size: 'small' },
};

export const Gray: Story = {
    render: () => ({
        components: { STSpinner },
        template: '<STSpinner class="gray" />',
    }),
};
