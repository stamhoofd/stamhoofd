import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STSegmentedControl from './STSegmentedControl.vue';

const meta = {
    title: 'Inputs/STSegmentedControl',
    component: STSegmentedControl,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
    args: { items: ['Kolommen', 'Lijst'], size: 'medium' },
    argTypes: { size: { control: 'inline-radio', options: ['small', 'medium'] }, margin: { control: 'inline-radio', options: ['default', 'none'] } },
    render: args => ({
        components: { STSegmentedControl },
        setup: () => ({ args, selection: ref(args.items[0]) }),
        template: '<STSegmentedControl v-bind="args" v-model="selection" />',
    }),
} satisfies Meta<typeof STSegmentedControl>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Small: Story = { args: { size: 'small' } };

/** Without the room below it, when the parent decides the spacing. */
export const NoMargin: Story = { args: { margin: 'none' } };

export const DisabledOption: Story = {
    args: { items: ['Dag', 'Week', 'Maand'], disabledItems: ['Week'] },
};

export const Icons: Story = {
    args: { items: ['laptop', 'smartphone'], icons: ['laptop', 'smartphone'], labels: ['Computer', 'Telefoon'] },
};

export const Counts: Story = {
    args: { items: ['Opbrengsten', 'Kosten'], counts: ['7', '4'] },
};

export const LongLabels: Story = {
    args: { items: ['Alle inschrijvingen van dit werkjaar', 'Inschrijvingen op de wachtlijst'] },
};

export const Empty: Story = {
    args: { items: [] },
};
