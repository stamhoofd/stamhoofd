import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STStatusIcon from './STStatusIcon.vue';

const meta = {
    title: 'Typography/STStatusIcon',
    component: STStatusIcon,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Het icoon van een status of resultaat, zoals een aanwezigheid in het linkerdeel van een lijstrij. Dezelfde status heeft overal dezelfde kleur, ook in een [STStatusPicker](/docs/inputs-ststatuspicker--docs). Gebruik gevulde ronde iconen. Geef `label` mee als de status niet in tekst naast het icoon staat. Gebruik [STIcon](/docs/typography-sticon--docs) voor andere iconen.',
            },
        },
    },
    argTypes: {
        variant: { control: 'inline-radio', options: ['success', 'warning', 'error', 'gray'] },
        size: { control: 'inline-radio', options: ['small', 'medium', 'large'] },
    },
    args: { icon: 'success', variant: 'success', label: 'Aanwezig' },
} satisfies Meta<typeof STStatusIcon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Success: Story = {};
/** The question mark is dark: a light one on yellow is unreadable. */
export const Warning: Story = { args: { icon: 'help', variant: 'warning', label: 'Misschien' } };
export const ErrorStatus: Story = { name: 'Error', args: { icon: 'canceled', variant: 'error', label: 'Afwezig' } };
export const Gray: Story = { args: { icon: 'declined', variant: 'gray', label: 'Verontschuldigd' } };

export const Sizes: Story = {
    render: () => ({
        components: { STStatusIcon },
        template: `
            <div style="display: grid; gap: 12px">
                <div v-for="size of ['small', 'medium', 'large']" :key="size" style="display: flex; gap: 12px">
                    <STStatusIcon icon="success" variant="success" label="Aanwezig" :size="size" />
                    <STStatusIcon icon="help" variant="warning" label="Misschien" :size="size" />
                    <STStatusIcon icon="canceled" variant="error" label="Afwezig" :size="size" />
                    <STStatusIcon icon="declined" label="Verontschuldigd" :size="size" />
                </div>
            </div>`,
    }),
};
