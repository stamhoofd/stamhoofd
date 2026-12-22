import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STRadio from './STRadio.vue';
import STRadioGroup from './STRadioGroup.vue';

const meta = {
    title: 'Inputs/STRadioGroup',
    component: STRadioGroup,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
    args: { label: 'Geslacht' },
    render: args => ({
        components: { STRadio, STRadioGroup },
        setup: () => ({ args, selected: ref('female') }),
        template: `
            <STRadioGroup v-bind="args">
                <STRadio v-model="selected" value="male">Man</STRadio>
                <STRadio v-model="selected" value="female">Vrouw</STRadio>
                <STRadio v-model="selected" value="other">Andere</STRadio>
            </STRadioGroup>`,
    }),
} satisfies Meta<typeof STRadioGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The radios stand next to each other and wrap. The group gives them one name, so the arrow keys move the selection. */
export const Default: Story = {};

/** Up to 550 px the radios stand below each other. */
export const Phone: Story = {
    globals: { viewport: { value: 'phone' } },
};

export const WithDisabledOption: Story = {
    args: { label: 'Donkere modus' },
    render: args => ({
        components: { STRadio, STRadioGroup },
        setup: () => ({ args, selected: ref('off') }),
        template: `
            <STRadioGroup v-bind="args">
                <STRadio v-model="selected" value="off">Uit</STRadio>
                <STRadio v-model="selected" value="on">Aan</STRadio>
                <STRadio v-model="selected" value="auto" disabled>Automatisch</STRadio>
            </STRadioGroup>`,
    }),
};

export const LongLabels: Story = {
    args: { label: 'Wachtlijst' },
    render: args => ({
        components: { STRadio, STRadioGroup },
        setup: () => ({ args, selected: ref('all') }),
        template: `
            <STRadioGroup v-bind="args">
                <STRadio v-model="selected" value="all">Iedereen komt op de wachtlijst en wordt handmatig toegelaten</STRadio>
                <STRadio v-model="selected" value="new">Enkel nieuwe leden komen op de wachtlijst, bestaande leden schrijven meteen in</STRadio>
            </STRadioGroup>`,
    }),
};
