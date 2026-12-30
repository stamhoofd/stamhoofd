import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STProportionLine from './STProportionLine.vue';

const meta = {
    title: 'Feedback/STProportionLine',
    component: STProportionLine,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Enkel de balk van een [STProportionBar](/docs/feedback-stproportionbar--docs), bijvoorbeeld in elke rij van een lijst. Zet de aantallen of percentages er altijd als tekst naast: schermlezers slaan de balk over.',
            },
        },
    },
    args: {
        items: [
            { key: 'present', value: 9, variant: 'success' },
            { key: 'excused', value: 2, variant: 'gray' },
            { key: 'absent', value: 1, variant: 'error' },
        ],
    },
} satisfies Meta<typeof STProportionLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
/** Without a total, the bar stays gray. */
export const Empty: Story = { args: { items: [] } };
