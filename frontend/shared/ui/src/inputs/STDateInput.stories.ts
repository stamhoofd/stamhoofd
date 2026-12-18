import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { onMounted, ref, useTemplateRef } from 'vue';
import { menuSurface } from '../../tests/menuExamples.ts';
import STMenu from '../overlays/STMenu.vue';
import STMenuField from '../overlays/STMenuField.vue';
import STMenuItem from '../overlays/STMenuItem.vue';
import type { CalendarDate } from './DateInput.ts';
import STDateInput from './STDateInput.vue';

const meta = {
    title: 'Inputs/STDateInput',
    component: STDateInput,
    tags: ['autodocs'],
    args: { label: 'Geboortedatum' },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Het datumveld van `DateSelection`, met dezelfde markup en klassen. Typ dag, maand en jaar: het veld springt vanzelf naar het volgende deel, en pijl omhoog en omlaag verhogen of verlagen het deel met de focus. Op smartphones toont het de datum als tekst.',
                    '',
                    'De waarde is een dag zonder tijd of tijdzone (`CalendarDate`, maand 1 tot 12). `DateSelection` in `@stamhoofd/components` zet die om naar een `Date` in de tijdzone van Stamhoofd en opent de kalender bij `focus` of `click`. De kalender zit daarom niet in dit pakket.',
                    '',
                    'Met `keep-focus` blijft de focus na een volledige datum in het jaar en wordt de datum meteen opgeslagen, zodat Enter de ouder bereikt, zoals in een `STMenuField`.',
                ].join('\n'),
            },
        },
    },
} satisfies Meta<typeof STDateInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
    render: args => ({
        components: { STDateInput },
        setup: () => ({ args, value: ref<CalendarDate | null>(null) }),
        template: '<div style="max-width: 315px"><STDateInput v-bind="args" v-model="value" /></div>',
    }),
};

export const Filled: Story = {
    render: args => ({
        components: { STDateInput },
        setup: () => ({ args, value: ref<CalendarDate | null>({ year: 2016, month: 3, day: 14 }) }),
        template: '<div style="max-width: 315px"><STDateInput v-bind="args" v-model="value" /></div>',
    }),
};

export const Invalid: Story = {
    args: { invalid: true },
    render: args => ({
        components: { STDateInput },
        setup: () => ({ args, value: ref<CalendarDate | null>(null) }),
        template: '<div style="max-width: 315px"><STDateInput v-bind="args" v-model="value" /></div>',
    }),
};

export const Focus: Story = {
    render: args => ({
        components: { STDateInput },
        setup() {
            const input = useTemplateRef<InstanceType<typeof STDateInput>>('input');
            onMounted(() => input.value?.focus());
            return { args, value: ref<CalendarDate | null>({ year: 2016, month: 3, day: 14 }) };
        },
        template: '<div style="max-width: 315px"><STDateInput ref="input" v-bind="args" v-model="value" /></div>',
    }),
};

export const Smartphone: Story = {
    globals: { viewport: { value: 'phone', isRotated: false } },
    render: args => ({
        components: { STDateInput },
        setup: () => ({ args, empty: ref<CalendarDate | null>(null), filled: ref<CalendarDate | null>({ year: 2016, month: 3, day: 14 }) }),
        template: `
            <div style="display: grid; gap: 12px">
                <STDateInput v-bind="args" v-model="empty" />
                <STDateInput v-bind="args" v-model="filled" />
            </div>`,
    }),
};

export const InMenu: Story = {
    decorators: [menuSurface],
    parameters: { layout: 'fullscreen' },
    render: args => ({
        components: { STDateInput, STMenu, STMenuField, STMenuItem },
        setup: () => ({ args, value: ref<CalendarDate | null>(null), checked: ref('before') }),
        template: `
            <STMenu title="Geboortedatum" submit-label="Toepassen">
                <template #prefix>
                    <STMenuField>
                        <STDateInput v-bind="args" v-model="value" keep-focus />
                    </STMenuField>
                </template>
                <STMenuItem label="Voor" check="checkmark" :checked="checked === 'before'" @click="checked = 'before'" />
                <STMenuItem label="Na" check="checkmark" :checked="checked === 'after'" @click="checked = 'after'" />
                <STMenuItem label="Is leeg" check="checkmark" :checked="checked === 'empty'" @click="checked = 'empty'" />
            </STMenu>`,
    }),
};
