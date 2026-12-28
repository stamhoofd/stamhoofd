import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { withNavigation } from '../../tests/withNavigation.ts';
import STColorInput from './STColorInput.vue';
import STInputBox from './STInputBox.vue';

const meta = {
    title: 'Inputs/STColorInput',
    component: STColorInput,
    tags: ['autodocs'],
    decorators: [withNavigation],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Een veld voor een hexcode, met een knop die een [STColorPicker](/docs/inputs-stcolorpicker--docs) opent. Gebruik in de apps `ColorInput` van `@stamhoofd/components`, die ook valideert.',
            },
        },
    },
    args: { placeholder: 'Geen kleur' },
    render: args => ({
        components: { STColorInput, STInputBox },
        setup: () => ({ args, color: ref(args.modelValue) }),
        template: '<STInputBox v-slot="{ id }" label="Hoofdkleur" style="max-width: 320px"><STColorInput v-bind="args" :id="id" v-model="color" /></STInputBox>',
    }),
} satisfies Meta<typeof STColorInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { modelValue: '#2FA84F' } };

export const Empty: Story = { args: { modelValue: '' } };

/** With a button in the hex field of the color picker to clear the color again. */
export const Optional: Story = { args: { modelValue: '#2FA84F', optional: true } };

/** The color of, for example, the association applies until the user chooses another one. Only the button shows it. */
export const Inherited: Story = { args: { modelValue: '', optional: true, placeholder: 'Standaardkleur', placeholderColor: '#e64398' } };

export const Invalid: Story = { args: { modelValue: '#2FA', invalid: true } };

export const Disabled: Story = { args: { modelValue: '#2FA84F', disabled: true } };
