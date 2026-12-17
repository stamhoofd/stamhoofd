import STIconButton from '#actions/STIconButton.vue';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STContextMenu from './STContextMenu.vue';

const meta = {
    title: 'Overlays/STContextMenu',
    component: STContextMenu,
    tags: ['autodocs'],
    args: {
        label: 'Meer acties',
        actions: [
            { id: 'all', label: 'Alles selecteren', icon: 'check-box' },
            { id: 'none', label: 'Alles deselecteren', icon: 'canceled' },
        ],
    },
    render: args => ({
        components: { STIconButton, STContextMenu },
        setup: () => ({ args }),
        template: `
            <STIconButton icon="more" :label="args.label" @click="$refs.menu.open($event)" />
            <STContextMenu ref="menu" v-bind="args" />
        `,
    }),
} satisfies Meta<typeof STContextMenu>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Empty: Story = {
    args: { actions: [] },
};
export const LongLabel: Story = {
    args: { actions: [{ id: 'remove', label: 'Alle geselecteerde gegevens definitief verwijderen', icon: 'trash', destructive: true }] },
};
