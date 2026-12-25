import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STDefinitionList from '../typography/STDefinitionList.vue';
import STDefinitionListItem from '../typography/STDefinitionListItem.vue';
import STColumns from './STColumns.vue';

const meta = {
    title: 'Layout/STColumns',
    component: STColumns,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Blokken met informatie naast elkaar, zoals twee keer een `STDefinitionList` met `layout="inline"`. Elke kolom is minstens 250 px breed: kolommen die niet passen, komen onder elkaar. Gebruik `STSplitInputs` voor velden van een formulier.',
            },
        },
    },
} satisfies Meta<typeof STColumns>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TwoColumns: Story = {
    render: () => ({
        components: { STColumns, STDefinitionList, STDefinitionListItem },
        template: `
            <STColumns>
                <STDefinitionList layout="inline">
                    <STDefinitionListItem label="Betaalprovider" value="Mollie" />
                    <STDefinitionListItem label="Datum" value="22 december 2026" />
                </STDefinitionList>
                <STDefinitionList layout="inline">
                    <STDefinitionListItem label="Opbrengsten" value="€ 2.831,75" />
                    <STDefinitionListItem label="Kosten" value="€ 21,54" />
                </STDefinitionList>
            </STColumns>`,
    }),
};
