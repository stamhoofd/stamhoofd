import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STDetail from '../typography/STDetail.vue';
import STTag from '../typography/STTag.vue';
import STSummary from './STSummary.vue';

const meta = {
    title: 'Layout/STSummary',
    component: STSummary,
    tags: ['autodocs'],
    args: { title: 'Kookatelier', suffix: 'Groep B', value: '12/20' },
    parameters: {
        docs: {
            description: {
                component: 'Plaats STSummary in het standaard slot van STListItem voor een titel met optionele toelichting en een waarde rechts. Gebruik #right voor extra context vóór de waarde, STDetail voor tekst en #footer voor labels. Laat lege slots weg. De ouder bepaalt de rijafstand en interactie.',
            },
        },
    },
} satisfies Meta<typeof STSummary>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Activity: Story = {};
export const TitleOnly: Story = {
    args: { title: 'Kookatelier', suffix: undefined, value: undefined },
};
export const LongTitle: Story = {
    args: { title: 'Kookatelier voor kinderen en hun grootouders in het ontmoetingscentrum' },
    render: args => ({
        components: { STSummary, STDetail, STTag },
        setup: () => ({ args }),
        template: `
            <STSummary v-bind="args">
                <STDetail label="Breng zelf een keukenschort mee." />
                <template #footer>
                    <STTag icon="location" label="Gent" />
                </template>
            </STSummary>
        `,
    }),
};
