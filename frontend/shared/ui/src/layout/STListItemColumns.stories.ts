import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STListItem from './STListItem.vue';
import STListItemColumns from './STListItemColumns.vue';

const meta = {
    title: 'Layout/STListItemColumns',
    component: STListItemColumns,
    tags: ['autodocs'],
    args: { columns: ['Lotte Peeters', 'Kapoenen', '8 jaar', '€ 0,00'] },
    render: args => ({
        components: { STListItem, STListItemColumns },
        setup: () => ({ args }),
        template: '<STListItem><STListItemColumns v-bind="args" /></STListItem>',
    }),
} satisfies Meta<typeof STListItemColumns>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AlleKolommen: Story = {};
export const AlleenTitel: Story = { args: { columns: ['Lotte Peeters'] } };
export const LeegVeld: Story = { args: { columns: ['Lotte Peeters', '', '8 jaar'] } };
export const LangeWaarden: Story = {
    args: { columns: ['Familie Janssens-Verbruggen en Van den Broeck', 'Jongverkenners van de zaterdagmiddagwerking in Gent'] },
};
