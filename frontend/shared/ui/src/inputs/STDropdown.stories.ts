import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STDropdown from './STDropdown.vue';

const meta = {
    title: 'Inputs/STDropdown',
    component: STDropdown,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
    args: { modelValue: 'some', disabled: false, label: 'Voor wie is deze vragenlijst optioneel?' },
    render: args => ({
        components: { STDropdown },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: `
            <STDropdown v-bind="args" v-model="value">
                <option value="everyone">Voor iedereen</option>
                <option value="some">Voor sommige leden</option>
                <option value="nobody">Voor niemand</option>
            </STDropdown>`,
    }),
} satisfies Meta<typeof STDropdown>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Disabled: Story = {
    args: { disabled: true },
};
