import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STColorSwatches from './STColorSwatches.vue';

const meta = {
    title: 'Inputs/STColorSwatches',
    component: STColorSwatches,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Een kleur kiezen uit een vaste rij bolletjes. Het laatste bolletje opent een [STColorPicker](/docs/inputs-stcolorpicker--docs) eronder voor elke andere kleur.',
            },
        },
    },
    render: args => ({
        components: { STColorSwatches },
        setup: () => ({ args, color: ref(args.modelValue) }),
        template: '<div style="max-width: 340px"><STColorSwatches v-bind="args" v-model="color" /></div>',
    }),
} satisfies Meta<typeof STColorSwatches>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { modelValue: '#0053ff' } };

/** Before the user chose a color. */
export const Empty: Story = { args: { modelValue: null } };

/** A color that is none of the circles shows inside the last one. */
export const CustomColor: Story = { args: { modelValue: '#a3541f' } };

/** An inherited color has a lighter ring, until the user chooses a color. */
export const Placeholder: Story = { args: { modelValue: null, placeholder: '#2fa84f' } };
