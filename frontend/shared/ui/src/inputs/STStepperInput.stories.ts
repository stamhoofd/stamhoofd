import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STStepperInput from './STStepperInput.vue';

const meta = {
    title: 'Inputs/STStepperInput',
    component: STStepperInput,
    tags: ['autodocs'],
    args: { modelValue: 2, decreaseLabel: 'Verlagen', increaseLabel: 'Verhogen', label: 'Aantal' },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een min- en een plusknop die een aantal met 1 verlagen of verhogen. Vervangt de markup van `StepperInput` uit `@stamhoofd/components`, met dezelfde klassen. `StepperInput` blijft de wrapper die de vertaalde namen van de knoppen en de melding bij een limiet toevoegt.',
                    '',
                    'De component toont het aantal zelf niet: zet het ernaast, of gebruik de knoppen naast een getalveld. De knoppen zijn bereikbaar met Tab, en pijl omhoog en omlaag verhogen en verlagen. Bij `min` of `max` is de knop van die richting vaag en `aria-disabled`: hij houdt de focus, en een klik geeft het event `limit`.',
                    '',
                    'Op aanraakschermen is het aanraakgebied van elke knop minstens 44 px hoog, zonder dat de knoppen groter worden.',
                ].join('\n'),
            },
        },
    },
} satisfies Meta<typeof STStepperInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: args => ({
        components: { STStepperInput },
        setup: () => ({ args, amount: ref(2) }),
        template: '<STStepperInput v-bind="args" v-model="amount" />',
    }),
};

const states = `
    <div style="display: grid; grid-template-columns: auto auto; gap: 12px 15px; justify-content: start; align-items: center">
        <span>Tussen 1 en 5: {{ amount }}</span>
        <STStepperInput v-bind="args" v-model="amount" :min="1" :max="5" />
        <span>Minimum bereikt</span>
        <STStepperInput v-bind="args" :model-value="1" :min="1" />
        <span>Maximum bereikt</span>
        <STStepperInput v-bind="args" :model-value="5" :max="5" />
        <span>Eén mogelijke waarde</span>
        <STStepperInput v-bind="args" :model-value="1" :min="1" :max="1" />
        <span>Uitgeschakeld</span>
        <STStepperInput v-bind="args" :model-value="2" disabled />
    </div>`;

export const States: Story = {
    render: args => ({
        components: { STStepperInput },
        setup: () => ({ args, amount: ref(2) }),
        template: states,
    }),
};

/** Phones have higher fields (43 px), and a touch area of at least 44 px. */
export const Smartphone: Story = {
    globals: { viewport: { value: 'phone', isRotated: false } },
    render: args => ({
        components: { STStepperInput },
        setup: () => ({ args, amount: ref(2) }),
        template: states,
    }),
};
