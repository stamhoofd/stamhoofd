import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STDropdown from './STDropdown.vue';

const meta = {
    title: 'Inputs/STDropdown',
    component: STDropdown,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
    args: { modelValue: 'some', disabled: false, label: 'Voor wie is deze vragenlijst optioneel?', size: 'medium', width: 'default' },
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

// STFilterPill (STA-1768) does not exist yet: 28 px high placeholders
const pill = '<span style="display: inline-flex; align-items: center; height: 28px; box-sizing: border-box; padding: 0 10px; border: 1px solid var(--color-border, #ccc); border-radius: 8px; font-size: 14px;">PILL</span>';

/** 28 px high, for the en/of choice between pills. On phones the font stays 16 px so iOS does not zoom. */
export const Small: Story = {
    args: { size: 'small', modelValue: 'and', label: 'En of of' },
    render: args => ({
        components: { STDropdown },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: `
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px;">
                ${pill.replace('PILL', 'Leeftijdsgroep is Givers, Jins, Leiding')}
                <STDropdown v-bind="args" v-model="value">
                    <option value="and">en</option>
                    <option value="or">of</option>
                </STDropdown>
                ${pill.replace('PILL', 'Leeftijd ≥ 18')}
            </div>`,
    }),
};

/** Fills the width of its container, also in a flex row. */
export const FullWidth: Story = {
    args: { width: 'full' },
    render: args => ({
        components: { STDropdown },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: `
            <div style="display: flex; gap: 8px;">
                <STDropdown v-bind="args" v-model="value">
                    <option value="everyone">Voor iedereen</option>
                    <option value="some">Voor sommige leden</option>
                    <option value="nobody">Voor niemand</option>
                </STDropdown>
            </div>`,
    }),
};

export const SmallFullWidth: Story = {
    args: { size: 'small', width: 'full' },
    render: FullWidth.render,
};
