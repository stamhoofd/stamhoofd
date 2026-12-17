import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STList from './STList.vue';
import STListItem from './STListItem.vue';

const meta = {
    title: 'Layout/STListItem',
    component: STListItem,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
    },
    args: {
        selectable: false,
        disabled: false,
    },
    decorators: [
        () => ({ components: { STList }, template: '<STList><story /></STList>' }),
    ],
} satisfies Meta<typeof STListItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: args => ({
        components: { STListItem },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <h3 class="style-title-list">Kapoenen</h3>
                <p class="style-description-small">6 - 8 jaar</p>
            </STListItem>`,
    }),
};

/** Renders a button with a hover state, e.g. to open a detail view. */
export const Selectable: Story = {
    args: {
        selectable: true,
    },
    render: args => ({
        components: { STListItem },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <h3 class="style-title-list">Kapoenen</h3>
                <template #right><span class="icon arrow-right-small gray" /></template>
            </STListItem>`,
    }),
};

export const WithLeftAndRight: Story = {
    render: args => ({
        components: { STListItem },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <template #left><span class="icon group" /></template>
                <h3 class="style-title-list">Welpen</h3>
                <p class="style-description-small">24 leden</p>
                <template #right><span class="style-tag">Volzet</span></template>
            </STListItem>`,
    }),
};

export const Disabled: Story = {
    args: {
        selectable: true,
        disabled: true,
    },
    render: Selectable.render,
};
