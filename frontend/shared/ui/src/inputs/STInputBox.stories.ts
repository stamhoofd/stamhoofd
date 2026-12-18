import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STButton from '#actions/STButton.vue';
import STInput from './STInput.vue';
import STInputBox from './STInputBox.vue';

const meta = {
    title: 'Inputs/STInputBox',
    component: STInputBox,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STInputBox rond elk veld van een formulier: het toont de naam van het veld erboven en een fout eronder. Geef `id` en `describedBy` uit de slot door aan het veld, zodat een klik op de naam het veld selecteert en een schermlezer de naam en de fout voorleest.',
                    '',
                    '```vue',
                    '<STInputBox v-slot="{ id, describedBy }" label="Naam" :error="error">',
                    '    <STInput :id="id" v-model="name" :aria-describedby="describedBy" />',
                    '</STInputBox>',
                    '```',
                    '',
                    '### Migratie van `STInputBox` uit `@stamhoofd/components`',
                    '',
                    'De `STInputBox` van `@stamhoofd/components` is een wrapper rond deze component: hij rendert dezelfde `.st-input-box` en voegt de fouten van een `ErrorBox` toe (`error-fields`, `error-box`). Gebruik die wrapper in formulieren die fouten van de server of van een validator tonen. Gebruik deze component rechtstreeks wanneer je de fout zelf als vertaalde tekst hebt: `title` wordt dan `label`, en de klasse `max` wordt `width="full"`.',
                    '',
                    'Een wrapper die zijn eigen fouten rendert, gebruikt de slot `errors` en zet `invalid` zodra er een fout zichtbaar is.',
                ].join('\n'),
            },
        },
    },
    args: { label: 'Naam' },
    render: args => ({
        components: { STInputBox, STInput },
        setup: () => ({ args, value: ref('Hardware key secretariaat') }),
        template: `
            <STInputBox v-bind="args" v-slot="{ id, describedBy }">
                <STInput :id="id" v-model="value" :aria-describedby="describedBy" :invalid="!!args.error" placeholder="Bv. Hardware key secretariaat" />
            </STInputBox>`,
    }),
} satisfies Meta<typeof STInputBox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithError: Story = {
    name: 'With an error',
    args: { error: 'Geef de sleutel een naam.' },
};

export const FullWidth: Story = {
    name: 'Full width',
    args: { width: 'full' },
};

export const WithButton: Story = {
    name: 'With a button beside the label',
    render: args => ({
        components: { STInputBox, STInput, STButton },
        setup: () => ({ args, value: ref('') }),
        template: `
            <STInputBox v-bind="args">
                <template #right><STButton variant="text" size="small">Voorstel</STButton></template>
                <template #default="{ id }">
                    <STInput :id="id" v-model="value" placeholder="Bv. Hardware key secretariaat" />
                </template>
            </STInputBox>`,
    }),
};

export const WithoutLabel: Story = {
    name: 'Without a label',
    args: { label: '' },
    render: args => ({
        components: { STInputBox, STInput },
        setup: () => ({ args, value: ref('') }),
        template: `
            <STInputBox v-bind="args" v-slot="{ describedBy }">
                <STInput v-model="value" aria-label="Naam van de sleutel" :aria-describedby="describedBy" placeholder="Naam van de sleutel" />
            </STInputBox>`,
    }),
};

export const Indent: Story = {
    name: 'Indented',
    args: { indent: true },
};

export const CustomErrors: Story = {
    name: 'With its own errors',
    args: { invalid: true },
    render: args => ({
        components: { STInputBox, STInput },
        setup: () => ({ args, value: ref('Hardware key secretariaat') }),
        template: `
            <STInputBox v-bind="args">
                <template #default="{ id, describedBy }">
                    <STInput :id="id" v-model="value" :aria-describedby="describedBy" invalid />
                </template>
                <template #errors>
                    <div class="error-box-parent"><div class="error-box">Er bestaat al een sleutel met deze naam.</div></div>
                    <div class="error-box-parent"><div class="error-box">De naam mag geen cijfers bevatten.</div></div>
                </template>
            </STInputBox>`,
    }),
};
