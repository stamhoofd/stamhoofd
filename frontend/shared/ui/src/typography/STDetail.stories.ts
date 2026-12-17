import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STDetail from './STDetail.vue';

const meta = {
    title: 'Typography/STDetail',
    component: STDetail,
    tags: ['autodocs'],
    args: { label: 'Hoofdingang\nVerdieping 2' },
    parameters: {
        docs: {
            description: {
                component: 'Gebruik voor secundaire tekst die volledig leesbaar moet blijven. Vervang een los icoon met tekst door `<STDetail icon="feedback-line" label="Bel aan bij de zijdeur" />`. Voor een kort, afgekort label gebruik je STTag.',
            },
        },
    },
} satisfies Meta<typeof STDetail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Text: Story = {};
export const Note: Story = {
    args: { icon: 'feedback-line', label: 'Bel aan bij de zijdeur. De hoofdingang is tijdens de werken enkel toegankelijk via de binnenplaats.' },
};
export const Warning: Story = {
    args: { icon: 'warning', variant: 'warning', label: 'Bijna volzet' },
};
