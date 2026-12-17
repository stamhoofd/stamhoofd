import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STListItemDetail from './STListItemDetail.vue';

const meta = {
    title: 'Typography/STListItemDetail',
    component: STListItemDetail,
    tags: ['autodocs'],
    args: { label: 'Hoofdingang\nVerdieping 2' },
    parameters: {
        docs: {
            description: {
                component: 'Gebruik STListItemDetail voor secundaire tekst in STListItem of STListItemSummary. STListItem verzorgt de rij en interactie. De tekst blijft volledig leesbaar. Vervang een los icoon met tekst door `<STListItemDetail icon="feedback-line" label="Bel aan bij de zijdeur" />`. Voor een kort, afgekort label gebruik je STTag.',
            },
        },
    },
} satisfies Meta<typeof STListItemDetail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Text: Story = {};
export const Note: Story = {
    args: { icon: 'feedback-line', label: 'Bel aan bij de zijdeur. De hoofdingang is tijdens de werken enkel toegankelijk via de binnenplaats.' },
};
export const Warning: Story = {
    args: { icon: 'warning', variant: 'warning', label: 'Bijna volzet' },
};
