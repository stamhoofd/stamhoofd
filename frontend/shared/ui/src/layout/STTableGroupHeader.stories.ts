import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STTableGroupHeader from './STTableGroupHeader.vue';

const meta = {
    title: 'Layout/STTableGroupHeader',
    component: STTableGroupHeader,
    tags: ['autodocs'],
    args: { label: 'Nieuw', icon: 'new', variant: 'primary', count: 3 },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Vervang een losse groepsknop met iconen en tekst door `<STTableGroupHeader v-model:expanded="open" label="Afhalen" :count="aantal" />`. Gebruik bij een bestaande ingeklapte toestand het omgekeerde van die waarde. Laat expanded weg voor een vaste kop. De ouder bepaalt de inspringing van de lijst, de afstand tussen groepen en welke rijen zichtbaar zijn.',
            },
        },
    },
} satisfies Meta<typeof STTableGroupHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Static: Story = {};
export const Expanded: Story = { args: { expanded: true } };
export const Collapsed: Story = { args: { expanded: false } };
export const LoadingCount: Story = { args: { count: null } };
export const LabelOnly: Story = { args: { label: 'Afhalen', icon: undefined, variant: undefined, count: undefined } };
export const LongLabel: Story = {
    args: { label: 'Voltooid op alle locaties van de voorbije vijf jaar', icon: 'success', variant: 'success', count: '1.234.567', expanded: true },
    globals: { viewport: { value: 'phone', isRotated: false } },
};

/** The icons and colors of the order statuses, and of an answer that is not certain. */
export const Variants: Story = {
    render: () => ({
        components: { STTableGroupHeader },
        template: `
            <div style="display: grid; gap: 6px">
                <STTableGroupHeader label="Nieuw" icon="new" variant="primary" :count="3" />
                <STTableGroupHeader label="Verwerkt" icon="clock" variant="secondary" :count="2" />
                <STTableGroupHeader label="Ligt klaar" icon="box" variant="tertiary" :count="5" />
                <STTableGroupHeader label="Voltooid" icon="success" variant="success" :count="178" />
                <STTableGroupHeader label="Misschien" icon="help" variant="warning" :count="2" />
                <STTableGroupHeader label="Geannuleerd" icon="canceled" variant="error" :count="4" />
            </div>
        `,
    }),
};
