import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { menuSurface } from '../../tests/menuExamples.ts';
import STMenu from '../overlays/STMenu.vue';
import STMenuField from '../overlays/STMenuField.vue';
import STMenuItem from '../overlays/STMenuItem.vue';
import STPriceInput from './STPriceInput.vue';

const meta = {
    title: 'Inputs/STPriceInput',
    component: STPriceInput,
    tags: ['autodocs'],
    args: { label: 'Bedrag', placeholder: 'Bedrag', required: false, modelValue: null },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Vervangt `PriceInput` uit `@stamhoofd/components`: een `STNumberInput` voor bedragen. De waarde is in 1/10.000 euro, zoals `Formatter.price` (15 euro is 150000), en het veld rondt af op centen.',
                    '',
                    '`currency` is de tekst na het bedrag, standaard "euro" zoals in de bestaande prijsvelden.',
                ].join('\n'),
            },
        },
    },
} satisfies Meta<typeof STPriceInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
    render: args => ({
        components: { STPriceInput },
        setup: () => ({ args, value: ref<number | null>(null) }),
        template: '<div style="max-width: 315px"><STPriceInput v-bind="args" v-model="value" /></div>',
    }),
};

export const States: Story = {
    render: args => ({
        components: { STPriceInput },
        setup: () => ({ args, whole: ref<number | null>(15_0000), cents: ref<number | null>(12_5000), negative: ref<number | null>(-3_2500), euroSign: ref<number | null>(15_0000) }),
        template: `
            <div style="display: grid; gap: 12px; max-width: 315px">
                <STPriceInput v-bind="args" v-model="whole" label="Bedrag" />
                <STPriceInput v-bind="args" v-model="cents" label="Met centen" />
                <STPriceInput v-bind="args" v-model="negative" label="Negatief" />
                <STPriceInput v-bind="args" v-model="euroSign" label="Met €" currency="€" />
                <STPriceInput v-bind="args" :model-value="null" label="Ongeldig" invalid />
                <STPriceInput v-bind="args" :model-value="5_0000" label="Uitgeschakeld" disabled />
            </div>`,
    }),
};

export const Smartphone: Story = {
    globals: { viewport: { value: 'phone', isRotated: false } },
    render: args => ({
        components: { STPriceInput },
        setup: () => ({ args, empty: ref<number | null>(null), filled: ref<number | null>(12_5000) }),
        template: `
            <div style="display: grid; gap: 12px">
                <STPriceInput v-bind="args" v-model="empty" />
                <STPriceInput v-bind="args" v-model="filled" />
            </div>`,
    }),
};

export const InMenu: Story = {
    decorators: [menuSurface],
    parameters: { layout: 'fullscreen' },
    args: { label: 'Openstaand bedrag', placeholder: 'Bedrag' },
    render: args => ({
        components: { STPriceInput, STMenu, STMenuField, STMenuItem },
        setup: () => ({ args, value: ref<number | null>(null), checked: ref('gt') }),
        template: `
            <STMenu title="Openstaand bedrag" submit-label="Toepassen">
                <template #prefix>
                    <STMenuField>
                        <STPriceInput v-bind="args" v-model="value" ignore-arrow-keys />
                    </STMenuField>
                </template>
                <STMenuItem label="Gelijk aan" check="checkmark" :checked="checked === 'eq'" @click="checked = 'eq'" />
                <STMenuItem label="Groter dan" check="checkmark" :checked="checked === 'gt'" @click="checked = 'gt'" />
                <STMenuItem label="Kleiner dan" check="checkmark" :checked="checked === 'lt'" @click="checked = 'lt'" />
            </STMenu>`,
    }),
};
