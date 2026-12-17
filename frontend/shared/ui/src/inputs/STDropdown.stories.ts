import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STDropdown from './STDropdown.vue';

const meta = {
    title: 'Inputs/STDropdown',
    component: STDropdown,
    tags: ['autodocs'],
    argTypes: { modelValue: { control: false } },
    args: { label: 'Volgorde', modelValue: 'Nieuwste eerst' },
    render: args => ({
        components: { STDropdown },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: `
            <STDropdown v-bind="args" v-model="value">
                <option>Nieuwste eerst</option>
                <option>Oudste eerst</option>
            </STDropdown>
        `,
    }),
} satisfies Meta<typeof STDropdown>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Disabled: Story = { args: { disabled: true } };
