import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STSecondaryText from '#typography/STSecondaryText.vue';
import STThumbnail from '#typography/STThumbnail.vue';
import STTableRowTitle from './STTableRowTitle.vue';

const meta = {
    title: 'Layout/STTableRowTitle',
    component: STTableRowTitle,
    tags: ['autodocs'],
    args: { title: 'Lotte Peeters', suffix: '#1047', value: '€ 46' },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Titel van een tabelrij met optioneel achtervoegsel en een waarde rechts. Gebruik #right voor context zoals een waarschuwing vóór de waarde.',
            },
        },
    },
} satisfies Meta<typeof STTableRowTitle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Warning: Story = {
    render: args => ({
        components: { STTableRowTitle, STSecondaryText },
        setup: () => ({ args }),
        template: '<STTableRowTitle v-bind="args"><template #right><STSecondaryText icon="warning" variant="warning" label="Niet betaald" /></template></STTableRowTitle>',
    }),
};
export const Thumbnail: Story = {
    args: { title: 'Scouts Sint-Jan Hasselt', suffix: 'scouts-sint-jan', value: undefined },
    render: args => ({
        components: { STTableRowTitle, STThumbnail },
        setup: () => ({ args }),
        template: '<STTableRowTitle v-bind="args"><template #left><STThumbnail size="large" initials="SSJ" color="#168163" icon="group" /></template></STTableRowTitle>',
    }),
};
export const TitleOnly: Story = {
    args: { suffix: undefined, value: undefined },
};
export const LongTitle: Story = {
    args: { title: 'Familie Janssens-Verbruggen en Van den Broeck' },
    globals: { viewport: { value: 'phone', isRotated: false } },
};
