import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { welpen } from '../../tests/sampleImages.ts';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STListItemTitle from '../layout/STListItemTitle.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import type { StatusOption } from './StatusOption.ts';
import STStatusPicker from './STStatusPicker.vue';

const answers: StatusOption[] = [
    { value: 'present', label: 'Ik kom', icon: 'success', variant: 'success' },
    { value: 'maybe', label: 'Misschien', icon: 'help', variant: 'warning' },
    { value: 'absent', label: 'Ik kom niet', icon: 'canceled', variant: 'error' },
];

const results: StatusOption[] = [
    { value: 'present', label: 'Aanwezig', icon: 'success', variant: 'success' },
    { value: 'excused', label: 'Verontschuldigd', icon: 'declined', variant: 'gray' },
    { value: 'absent', label: 'Afwezig', icon: 'canceled', variant: 'error' },
];

const meta = {
    title: 'Inputs/STStatusPicker',
    // STStatusPicker is generic, which Storybook can't infer the props of
    component: STStatusPicker as any,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een keuze tussen twee of drie statussen naast elkaar, zoals **Ik kom**, **Misschien** en **Ik kom niet**. Zonder keuze hebben enkel de iconen een kleur, daarna enkel de gekozen status.',
                    '',
                    'Het is één tabstop: de pijltjes wijzigen de keuze. Bewaar de keuze bij een wijziging van `v-model`. Gebruik `choose` om iets extra te vragen, zoals een reden: dat event komt na een klik of de spatiebalk, ook als de status al gekozen was, maar niet bij de pijltjes.',
                    '',
                    '```vue',
                    '<STStatusPicker v-model="answer" :options="answers" label="Kom je?" @choose="askReason" />',
                    '```',
                    '',
                    'Gebruik `size="small"` in een lijstrij. Met `labels="all"` staat bij elk icoon ook de tekst. Met `labels="selected"` enkel bij de keuze, of bij de eerste status zonder keuze: voor op een telefoon. Zonder labels toont de rij de keuze zelf in tekst.',
                ].join('\n'),
            },
        },
    },
    argTypes: { size: { control: 'inline-radio', options: ['small', 'medium'] }, labels: { control: 'inline-radio', options: ['none', 'selected', 'all'] } },
    args: { modelValue: null, options: answers, label: 'Kom je?', size: 'medium', labels: 'none', disabled: false },
    render: args => ({
        components: { STStatusPicker },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: '<div style="max-width: 420px"><STStatusPicker v-bind="args" v-model="value" /></div>',
    }),
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const NoAnswer: Story = {};
export const Success: Story = { args: { modelValue: 'present' } };
export const Warning: Story = { args: { modelValue: 'maybe' } };
export const ErrorStatus: Story = { name: 'Error', args: { modelValue: 'absent' } };
export const Disabled: Story = { args: { modelValue: 'present', disabled: true } };
export const TwoOptions: Story = { args: { options: [answers[0], answers[2]] } };

/** A status without a judgement is gray. A long word gets more room than the other options. */
export const Results: Story = { args: { modelValue: 'excused', options: results, label: 'Aanwezigheid' } };

/** A text that does not fit wraps. */
export const LongLabels: Story = {
    args: {
        options: [
            { ...answers[0], label: 'Ik kom zeker naar de repetitie' },
            { ...answers[1], label: 'Ik weet het nog niet' },
            { ...answers[2], label: 'Ik kom deze keer niet' },
        ],
    },
};

/** Only icons, in a list row that shows the answer in text. */
export const Small: Story = {
    args: { size: 'small' },
    render: args => ({
        components: { STList, STListItem, STListItemTitle, STSecondaryText, STStatusPicker, STThumbnail },
        setup: () => ({ args, welpen, first: ref('present'), second: ref(null) }),
        template: `
            <STList>
                <STListItem>
                    <template #left><STThumbnail :src="welpen" size="large" radius="circle" /></template>
                    <STListItemTitle title="Lotte" />
                    <STSecondaryText label="Komt" />
                    <template #right><STStatusPicker v-bind="args" v-model="first" label="Komt Lotte?" /></template>
                </STListItem>
                <STListItem>
                    <template #left><STThumbnail initials="MP" size="large" radius="circle" /></template>
                    <STListItemTitle title="Mats" />
                    <STSecondaryText label="Nog geen antwoord" />
                    <template #right><STStatusPicker v-bind="args" v-model="second" label="Komt Mats?" /></template>
                </STListItem>
            </STList>`,
    }),
};

export const SmallWithLabels: Story = { args: { size: 'small', labels: 'all' } };
export const SmallWithSelectedLabel: Story = { args: { size: 'small', labels: 'selected', modelValue: 'maybe' } };
