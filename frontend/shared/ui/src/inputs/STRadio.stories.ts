import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STRadio from './STRadio.vue';

const meta = {
    title: 'Inputs/STRadio',
    component: STRadio,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
    args: { value: 'email', name: 'contact', disabled: false },
} satisfies Meta<typeof STRadio<string>>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Radios of one question share a name: Tab stops once at the question and the arrow keys move the selection. */
export const Default: Story = {
    render: args => ({
        components: { STRadio },
        setup: () => ({ args, selected: ref('phone') }),
        template: `
            <STRadio v-bind="args" v-model="selected">E-mail</STRadio>
            <STRadio v-model="selected" value="phone" :name="args.name">Telefoon</STRadio>
            <STRadio v-model="selected" value="letter" :name="args.name">Brief</STRadio>`,
    }),
};

/** On touch screens the circle is 22 px instead of 18 px. */
export const States: Story = {
    render: () => ({
        components: { STRadio },
        setup: () => ({ selected: ref('selected') }),
        template: `
            <STRadio v-model="selected" value="unselected" name="states">Niet gekozen</STRadio>
            <STRadio v-model="selected" value="selected" name="states">Gekozen</STRadio>
            <STRadio model-value="other" value="disabled" disabled>Uitgeschakeld</STRadio>
            <STRadio model-value="disabled" value="disabled" disabled>Uitgeschakeld en gekozen</STRadio>
            <STRadio v-model="selected" value="long" name="states">Stuur de ouders en voogden van alle leden een herinnering wanneer het openstaande bedrag na twee weken nog niet betaald is</STRadio>`,
    }),
};

/** Without visible text, a surrounding label or `aria-label` names the radio. */
export const WithoutText: Story = {
    render: () => ({
        components: { STRadio },
        setup: () => ({ selected: ref('a') }),
        template: `
            <STRadio v-model="selected" value="a" name="without-text" aria-label="Kapoenen" />
            <STRadio v-model="selected" value="b" name="without-text" aria-label="Welpen" />`,
    }),
};
