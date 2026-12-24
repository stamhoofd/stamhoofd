import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STSecondaryText from '#typography/STSecondaryText.vue';
import STTag from '#typography/STTag.vue';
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
                component: 'Titel van een tabelrij met optioneel achtervoegsel en een waarde rechts. Gebruik #right voor context zoals een waarschuwing vóór de waarde, en #description voor een compacte rij met tekst onder de titel.',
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

/** A compact row of two lines: the description beside the thumbnail, the tags on the right. */
export const Description: Story = {
    args: { title: '1182734.2612.03', suffix: undefined, value: '€ 2.812,61' },
    render: args => ({
        components: { STTableRowTitle, STSecondaryText, STTag, STThumbnail },
        setup: () => ({ args }),
        template: '<STTableRowTitle v-bind="args"><template #left><STThumbnail size="large" icon="bank" variant="gray" /></template><template #description><STSecondaryText label="22 december 2026" /></template><template #right><STTag icon="success" variant="success" label="Uitbetaald" /></template></STTableRowTitle>',
    }),
};

/** On a phone the tags move below the value. */
export const DescriptionPhone: Story = {
    ...Description,
    globals: { viewport: { value: 'phone', isRotated: false } },
};
export const TitleOnly: Story = {
    args: { suffix: undefined, value: undefined },
};
export const LongTitle: Story = {
    args: { title: 'Familie Janssens-Verbruggen en Van den Broeck' },
    globals: { viewport: { value: 'phone', isRotated: false } },
};
