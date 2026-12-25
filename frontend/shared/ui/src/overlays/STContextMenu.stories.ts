import STButton from '#actions/STButton.vue';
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
        components: { STButton, STContextMenu },
        setup: () => ({ args }),
        template: `
            <STButton variant="icon" icon="more" :label="args.label" @click="$refs.menu.open($event)" />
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

const groups = [
    { id: 'mail', label: 'Bericht sturen', icon: 'email' },
    { id: 'edit', label: 'Bewerken', icon: 'edit' },
    { id: 'export', label: 'Exporteren naar Excel', icon: 'download' },
    { id: 'delete', label: 'Verwijderen', icon: 'trash', destructive: true, separator: true },
];

/** A glass panel that grows out of the button and opens over it. */
export const IOS: Story = {
    name: 'iOS',
    args: { actions: groups },
    globals: {
        platform: 'iOS',
        viewport: { value: 'phone', isRotated: false },
    },
};

/** The menu of Material 3, which scales from the button. */
export const Android: Story = {
    args: { actions: groups },
    globals: {
        platform: 'android',
        viewport: { value: 'phone', isRotated: false },
    },
};
