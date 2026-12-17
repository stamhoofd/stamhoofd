import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STListItemDetail from '#typography/STListItemDetail.vue';
import STTag from '#typography/STTag.vue';
import STListItemSummary from './STListItemSummary.vue';

const meta = {
    title: 'Layout/STListItemSummary',
    component: STListItemSummary,
    tags: ['autodocs'],
    args: { title: 'Kookatelier', suffix: 'Groep B', value: '12/20' },
    parameters: {
        docs: {
            description: {
                component: 'STListItem verzorgt de rij, scheidingslijn en interactie. Plaats STListItemSummary in het standaardslot voor een titel met optionele toelichting en een waarde rechts. Gebruik #right voor extra context vóór de waarde, STListItemDetail voor tekst en #footer voor labels. Laat lege slots weg. De ouder bepaalt de rijafstand en interactie.',
            },
        },
    },
} satisfies Meta<typeof STListItemSummary>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Activity: Story = {};
export const TitleOnly: Story = {
    args: { title: 'Kookatelier', suffix: undefined, value: undefined },
};
export const LongTitle: Story = {
    args: { title: 'Kookatelier voor kinderen en hun grootouders in het ontmoetingscentrum' },
    render: args => ({
        components: { STListItemSummary, STListItemDetail, STTag },
        setup: () => ({ args }),
        template: `
            <STListItemSummary v-bind="args">
                <STListItemDetail label="Breng zelf een keukenschort mee." />
                <template #footer>
                    <STTag icon="location" label="Gent" />
                </template>
            </STListItemSummary>
        `,
    }),
};
