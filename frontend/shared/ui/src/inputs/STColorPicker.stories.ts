import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STColorPicker from './STColorPicker.vue';

const meta = {
    title: 'Inputs/STColorPicker',
    component: STColorPicker,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Elke kleur kiezen: een vlak voor de verzadiging en helderheid, een schuifbalk voor de kleur en een veld voor een hexcode. Gebruik in een formulier een [STColorInput](/docs/inputs-stcolorinput--docs), die deze kleurenkiezer opent.',
            },
        },
    },
    render: args => ({
        components: { STColorPicker },
        setup: () => ({ args, color: ref(args.modelValue) }),
        template: '<div style="max-width: 280px"><STColorPicker v-bind="args" v-model="color" /></div>',
    }),
} satisfies Meta<typeof STColorPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { modelValue: '#2fa84f' } };

/** Before a color is chosen. */
export const Empty: Story = { args: { modelValue: null } };

/** A cross in the hex field clears the color. */
export const Optional: Story = { args: { modelValue: '#2fa84f', optional: true } };

/** Starts at an inherited color, without choosing it. */
export const Placeholder: Story = { args: { modelValue: null, placeholder: '#e64398' } };
