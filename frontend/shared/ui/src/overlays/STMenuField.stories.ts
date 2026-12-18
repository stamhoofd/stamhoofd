import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { menuSurface, numberOperators } from '../../tests/menuExamples.ts';
import STMenu from './STMenu.vue';
import STMenuField from './STMenuField.vue';
import STMenuItem from './STMenuItem.vue';

const meta = {
    title: 'Overlays/STMenuField',
    component: STMenuField,
    tags: ['autodocs'],
    decorators: [menuSurface],
    parameters: {
        layout: 'fullscreen',
        docs: {
            description: {
                component: [
                    'Een invoerveld bovenaan een [STMenu](/docs/overlays-stmenu--docs), in `#prefix`, met de opties als rijen met een vinkje eronder. Het veld krijgt de focus wanneer de view verschijnt.',
                    '',
                    'Het veld en de rijen vormen één lijst: pijl omlaag verlaat het veld, pijl omhoog vanaf de eerste rij zet de focus terug in het veld. Enter in het veld stuurt `submit` op STMenu.',
                    '',
                    'Zonder slot is het een tekstveld met `v-model`. Vervang het via de slot door een ander invoerveld, zoals een getal of datum. STMenu gebruikt pijl omhoog en omlaag in dat veld om naar de opties te gaan, dus een invoerveld dat die toetsen zelf gebruikt (zoals een native `type=number` of `type=date`) verliest die functie.',
                    '',
                    'Verdwijnt het veld terwijl het de focus heeft (bv. bij “Is leeg”), dan gaat de focus naar de lijst.',
                ].join('\n'),
            },
        },
    },
    args: { label: 'Leeftijd', inputmode: 'numeric' },
} satisfies Meta<typeof STMenuField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: args => ({
        components: { STMenu, STMenuField, STMenuItem },
        setup: () => ({ args, value: ref('7'), operators: numberOperators, checked: ref('eq') }),
        template: `
            <STMenu title="Leeftijd" submit-label="Toepassen">
                <template #prefix>
                    <STMenuField v-bind="args" v-model="value" />
                </template>
                <STMenuItem v-for="operator of operators" :key="operator.id" :label="operator.label" check="checkmark" :checked="checked === operator.id" @click="checked = operator.id" />
            </STMenu>`,
    }),
};

export const WithPlaceholder: Story = {
    render: args => ({
        components: { STMenu, STMenuField, STMenuItem },
        setup: () => ({ args, value: ref('') }),
        template: `
            <STMenu title="Naam" submit-label="Toepassen">
                <template #prefix>
                    <STMenuField v-bind="args" v-model="value" />
                </template>
                <STMenuItem label="Bevat" check="checkmark" checked />
                <STMenuItem label="Bevat niet" check="checkmark" />
            </STMenu>`,
    }),
    args: { label: 'Naam', placeholder: 'Bv. Peeters', inputmode: 'text' },
};

export const Invalid: Story = {
    render: args => ({
        components: { STMenu, STMenuField, STMenuItem },
        setup: () => ({ args, value: ref('zeven'), operators: numberOperators, checked: ref('gte') }),
        template: `
            <STMenu title="Leeftijd" submit-label="Toepassen">
                <template #prefix>
                    <STMenuField v-bind="args" v-model="value" />
                </template>
                <STMenuItem v-for="operator of operators" :key="operator.id" :label="operator.label" check="checkmark" :checked="checked === operator.id" @click="checked = operator.id" />
            </STMenu>`,
    }),
    args: { invalid: true },
};
