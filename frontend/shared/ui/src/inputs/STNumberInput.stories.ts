import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { onMounted, ref, useTemplateRef } from 'vue';
import { menuSurface } from '../../tests/menuExamples.ts';
import STMenu from '../overlays/STMenu.vue';
import STMenuField from '../overlays/STMenuField.vue';
import STMenuItem from '../overlays/STMenuItem.vue';
import STNumberInput from './STNumberInput.vue';

const meta = {
    title: 'Inputs/STNumberInput',
    component: STNumberInput,
    tags: ['autodocs'],
    args: { label: 'Afstand', placeholder: 'Afstand', suffix: 'km', required: false },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Vervangt `FloatInput` uit `@stamhoofd/components`, met dezelfde markup, klassen en parsing. De waarde is een geheel getal: met `fraction-digits="2"` is 1 gelijk aan 0,01. Een komma of punt is het decimaalteken, behalve een punt voor precies drie cijfers: `1.250` is 1250. Bij meerdere punten of komma\'s telt enkel de laatste als decimaalteken, tenzij alles duizendtallen zijn: `1.250,50` en `1.250.50` zijn 1250,50 en `1.250.000` is 1250000. Ook spaties tussen groepen van drie cijfers zijn duizendtallen: `1 250` is 1250. Met `percentage` is `1.250` wel 1,25. Het veld rondt af op `round-fraction-digits`.',
                    '',
                    'Een waarde buiten `min` en `max` of tekst die geen getal is, toont de foutrand en wordt bij het verlaten van het veld verbeterd. Pijl omhoog en omlaag verhogen of verlagen met 1; `ignore-arrow-keys` laat die toetsen aan de ouder, zoals in een `STMenuField`.',
                    '',
                    'Het veld gebruikt `inputmode="decimal"`, of `numeric` voor gehele getallen. Op smartphones is de tekst 16 px, zodat iOS niet inzoomt. Voor bedragen: `STPriceInput`.',
                ].join('\n'),
            },
        },
    },
} satisfies Meta<typeof STNumberInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
    render: args => ({
        components: { STNumberInput },
        setup: () => ({ args, value: ref<number | null>(null) }),
        template: '<div style="max-width: 315px"><STNumberInput v-bind="args" v-model="value" /></div>',
    }),
};

export const States: Story = {
    render: args => ({
        components: { STNumberInput },
        setup: () => ({ args, whole: ref<number | null>(1500), decimals: ref<number | null>(1250), negative: ref<number | null>(-325), tooLarge: ref<number | null>(null) }),
        template: `
            <div style="display: grid; gap: 12px; max-width: 315px">
                <STNumberInput v-bind="args" v-model="whole" label="Geheel getal" />
                <STNumberInput v-bind="args" v-model="decimals" label="Met decimalen" />
                <STNumberInput v-bind="args" v-model="negative" label="Negatief" suffix="°C" />
                <STNumberInput v-bind="args" v-model="tooLarge" label="Ongeldig" invalid />
                <STNumberInput v-bind="args" :model-value="4200" label="Uitgeschakeld" disabled />
            </div>`,
    }),
};

export const WholeNumbers: Story = {
    args: { label: 'Aantal', placeholder: 'Aantal', suffix: 'stuks', fractionDigits: 0 },
    render: args => ({
        components: { STNumberInput },
        setup: () => ({ args, value: ref<number | null>(3) }),
        template: '<div style="max-width: 315px"><STNumberInput v-bind="args" v-model="value" /></div>',
    }),
};

/** Voor een zijpaneel met veel velden naast elkaar, zoals in de plattegrondbouwer. */
export const Small: Story = {
    args: { size: 'small', suffix: '', fractionDigits: 0 },
    render: args => ({
        components: { STNumberInput },
        setup: () => ({ args, width: ref<number | null>(320), height: ref<number | null>(150), angle: ref<number | null>(45) }),
        template: `
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; max-width: 280px">
                <STNumberInput v-bind="args" v-model="width" label="Breedte" />
                <STNumberInput v-bind="args" v-model="height" label="Hoogte" />
                <STNumberInput v-bind="args" v-model="angle" label="Draaien" suffix="°" />
            </div>`,
    }),
};

/** Een letter of icoon zegt wat het getal is als er geen plaats is voor een label boven het veld. `label` blijft de naam voor schermlezers. */
export const Marks: Story = {
    args: { size: 'small', suffix: '', fractionDigits: 0 },
    render: args => ({
        components: { STNumberInput },
        setup: () => ({ args, width: ref<number | null>(320), angle: ref<number | null>(45), curve: ref<number | null>(12), gap: ref<number | null>(20), start: ref<number | null>(1) }),
        template: `
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; max-width: 264px">
                <STNumberInput v-bind="args" v-model="width" label="Breedte" mark="B" />
                <STNumberInput v-bind="args" v-model="angle" label="Draaien" mark="°" />
                <STNumberInput v-bind="args" v-model="curve" label="Rijen buigen, in graden" icon="curve" />
                <STNumberInput v-bind="args" v-model="gap" label="Ruimte tussen de zetels" icon="seat" suffix="%" />
                <STNumberInput v-bind="args" v-model="width" label="Hoogte" mark="H" disabled />
                <STNumberInput v-bind="args" v-model="start" label="Eerste zetel van rij A" mark="A" mark-align="left" />
            </div>
            <div style="display: grid; gap: 12px; max-width: 264px; margin-top: 20px">
                <STNumberInput v-bind="args" v-model="width" size="medium" label="Breedte" mark="B" />
                <STNumberInput v-bind="args" v-model="start" size="medium" label="Eerste zetel van rij A" mark="A" mark-align="left" />
            </div>`,
    }),
};

export const Focus: Story = {
    render: args => ({
        components: { STNumberInput },
        setup() {
            const input = useTemplateRef<InstanceType<typeof STNumberInput>>('input');
            onMounted(() => input.value?.focus({ preventScroll: true }));
            return { args, value: ref<number | null>(1250) };
        },
        template: '<div style="max-width: 315px"><STNumberInput ref="input" v-bind="args" v-model="value" /></div>',
    }),
};

export const Smartphone: Story = {
    globals: { viewport: { value: 'phone', isRotated: false } },
    render: args => ({
        components: { STNumberInput },
        setup: () => ({ args, empty: ref<number | null>(null), filled: ref<number | null>(1250) }),
        template: `
            <div style="display: grid; gap: 12px">
                <STNumberInput v-bind="args" v-model="empty" />
                <STNumberInput v-bind="args" v-model="filled" />
            </div>`,
    }),
};

export const InMenu: Story = {
    decorators: [menuSurface],
    parameters: { layout: 'fullscreen' },
    args: { label: 'Leeftijd', placeholder: 'Getal', suffix: 'jaar', fractionDigits: 0 },
    render: args => ({
        components: { STNumberInput, STMenu, STMenuField, STMenuItem },
        setup: () => ({ args, value: ref<number | null>(null), checked: ref('gte') }),
        template: `
            <STMenu title="Leeftijd" submit-label="Toepassen">
                <template #prefix>
                    <STMenuField>
                        <STNumberInput v-bind="args" v-model="value" ignore-arrow-keys />
                    </STMenuField>
                </template>
                <STMenuItem label="Gelijk aan" check="checkmark" :checked="checked === 'eq'" @click="checked = 'eq'" />
                <STMenuItem label="Groter dan of gelijk aan" check="checkmark" :checked="checked === 'gte'" @click="checked = 'gte'" />
                <STMenuItem label="Kleiner dan" check="checkmark" :checked="checked === 'lt'" @click="checked = 'lt'" />
            </STMenu>`,
    }),
};
