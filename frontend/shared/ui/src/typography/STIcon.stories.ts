import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STIcon from './STIcon.vue';

const meta = {
    title: 'Typography/STIcon',
    component: STIcon,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Gebruik STIcon voor een herkenbaar symbool uit de Stamhoofd-iconenset. Naast tekst zoals “Voltooid” is het icoon decoratief. Geef een zelfstandig icoon een vertaald label zoals “Vergrendeld”. Gebruik voor een actie zoals “Sluiten” een knop met een toegankelijke naam. Maak het icoon zelf niet klikbaar.',
            },
        },
    },
    args: { name: 'success' },
} satisfies Meta<typeof STIcon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Decorative: Story = {
    render: args => ({
        components: { STIcon },
        setup: () => ({ args }),
        template: '<span><STIcon v-bind="args" /> Voltooid</span>',
    }),
};

export const WithLabel: Story = {
    args: { name: 'lock', label: 'Vergrendeld' },
};

export const Sizes: Story = {
    render: () => ({
        components: { STIcon },
        template: `
            <div style="display: flex; align-items: center; gap: 12px">
                <STIcon name="calendar" size="small" /> 14 px
                <STIcon name="calendar" size="medium" /> 20 px
                <STIcon name="calendar" size="large" /> 24 px
            </div>`,
    }),
};
