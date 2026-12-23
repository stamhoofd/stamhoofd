import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STTableRow from './STTableRow.vue';
import STTableRowAutoColumns from './STTableRowAutoColumns.vue';

const meta = {
    title: 'Layout/STTableRowAutoColumns',
    component: STTableRowAutoColumns,
    tags: ['autodocs'],
    args: { columns: ['Lotte Peeters', 'Kapoenen', '8 jaar', '€ 0'] },
    render: args => ({
        components: { STTableRow, STTableRowAutoColumns },
        setup: () => ({ args }),
        template: '<STTableRow :label="`Open ${args.columns[0]}`"><STTableRowAutoColumns v-bind="args" /></STTableRow>',
    }),
} satisfies Meta<typeof STTableRowAutoColumns>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AlleKolommen: Story = {};
export const AlleenTitel: Story = { args: { columns: ['Lotte Peeters'] } };
export const LeegVeld: Story = { args: { columns: ['Lotte Peeters', '', '8 jaar'] } };
export const LangeWaarden: Story = {
    args: { columns: ['Familie Janssens-Verbruggen en Van den Broeck', 'Jongverkenners van de zaterdagmiddagwerking in Gent'] },
};
