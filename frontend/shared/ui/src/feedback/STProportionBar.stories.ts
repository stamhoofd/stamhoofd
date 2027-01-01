import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STProportionBar from './STProportionBar.vue';

const meta = {
    title: 'Feedback/STProportionBar',
    component: STProportionBar,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Toont hoe een totaal verdeeld is, zoals hoe vaak iemand aanwezig was: een groot getal met tekst, een balk met een gekleurd stuk per onderdeel en een legende. Alle teksten zijn al vertaald. Een onderdeel met nul staat enkel in de legende.',
            },
        },
    },
    args: {
        value: 9,
        title: 'van de 12 keer aanwezig',
        items: [
            { key: 'present', label: 'aanwezig', value: 9, variant: 'success' },
            { key: 'excused', label: 'verontschuldigd', value: 2, variant: 'gray' },
            { key: 'absent', label: 'afwezig', value: 1, variant: 'error' },
        ],
    },
} satisfies Meta<typeof STProportionBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** The legend continues on the next line. */
export const Phone: Story = {
    globals: { viewport: { value: 'phone' } },
};

export const FourItems: Story = {
    args: {
        value: 12,
        title: 'van de 20 leden komen',
        items: [
            { key: 'present', label: 'komen', value: 12, variant: 'success' },
            { key: 'maybe', label: 'misschien', value: 2, variant: 'warning' },
            { key: 'absent', label: 'komen niet', value: 3, variant: 'error' },
            { key: 'none', label: 'zonder antwoord', value: 3, variant: 'gray' },
        ],
    },
};

export const OneItem: Story = {
    args: {
        value: 12,
        title: 'van de 12 keer aanwezig',
        items: [
            { key: 'present', label: 'aanwezig', value: 12, variant: 'success' },
            { key: 'excused', label: 'verontschuldigd', value: 0, variant: 'gray' },
            { key: 'absent', label: 'afwezig', value: 0, variant: 'error' },
        ],
    },
};

/** Opens the details, such as every activity. */
export const Selectable: Story = {
    args: { selectable: true },
};

/** Without a total, the bar stays gray. */
export const Empty: Story = {
    args: {
        value: 0,
        title: 'van de 0 keer aanwezig',
        items: [
            { key: 'present', label: 'aanwezig', value: 0, variant: 'success' },
            { key: 'excused', label: 'verontschuldigd', value: 0, variant: 'gray' },
            { key: 'absent', label: 'afwezig', value: 0, variant: 'error' },
        ],
    },
};
