import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STTableRowTitle from './STTableRowTitle.vue';
import STThumbnail from '../typography/STThumbnail.vue';

const meta = {
    title: 'Layout/STTableRowTitle',
    component: STTableRowTitle,
    tags: ['autodocs'],
    args: { title: 'Kookatelier', suffix: 'Groep B', value: '12/20' },
    parameters: {
        docs: {
            description: {
                component: 'Titel van een tabelrij met optioneel achtervoegsel en een waarde rechts. Gebruik #right voor context zoals een waarschuwing vóór de waarde.',
            },
        },
    },
} satisfies Meta<typeof STTableRowTitle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Activity: Story = {};
export const Organization: Story = {
    args: { title: 'Scouts Sint-Jan Hasselt', suffix: 'SJH', value: undefined },
    render: args => ({
        components: { STTableRowTitle, STThumbnail },
        setup: () => ({ args }),
        template: '<STTableRowTitle v-bind="args"><template #left><STThumbnail size="large" initials="SSJ" color="#168163" /></template></STTableRowTitle>',
    }),
};
export const TitleOnly: Story = {
    args: { title: 'Kookatelier', suffix: undefined, value: undefined },
};
export const LongTitle: Story = {
    args: { title: 'Kookatelier voor kinderen en hun grootouders in het ontmoetingscentrum' },
};
