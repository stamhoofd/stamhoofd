import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STSecondaryText from './STSecondaryText.vue';

const meta = {
    title: 'Typography/STSecondaryText',
    component: STSecondaryText,
    tags: ['autodocs'],
    args: { label: 'Hoofdingang\nVerdieping 2' },
    parameters: {
        docs: {
            description: {
                component: 'Gebruik STSecondaryText voor secundaire tekst onder de titel van een tabelrij of bij een filter. De tekst blijft volledig leesbaar. Vervang een los icoon met tekst door `<STSecondaryText icon="feedback-line" label="Bel aan bij de zijdeur" />`. Voor een kort, afgekort label gebruik je STTag.',
            },
        },
    },
} satisfies Meta<typeof STSecondaryText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Text: Story = {};
export const Note: Story = {
    args: { icon: 'feedback-line', label: 'Bel aan bij de zijdeur. De hoofdingang is tijdens de werken enkel toegankelijk via de binnenplaats.' },
};
export const Warning: Story = {
    args: { icon: 'warning', variant: 'warning', label: 'Bijna volzet' },
};
export const Success: Story = {
    args: { icon: 'success', variant: 'success', label: 'BTW-nummer' },
};
export const Loading: Story = {
    args: { loading: true, label: 'Opzoeken' },
};

/** Darker, for text above the placeholder of what is loading. */
export const Contrast: Story = {
    args: { label: 'Bij veel bestellingen kan dit even duren.', contrast: true },
};
