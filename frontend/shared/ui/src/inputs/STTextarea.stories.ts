import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { onMounted, ref, useTemplateRef } from 'vue';
import STTextarea from './STTextarea.vue';

const meta = {
    title: 'Inputs/STTextarea',
    component: STTextarea,
    tags: ['autodocs'],
    args: { label: 'Beschrijving', placeholder: 'Optioneel' },
    argTypes: {
        size: { control: 'inline-radio', options: ['small', 'medium', 'large'] },
    },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Vervangt `<textarea v-model="beschrijving" class="input" :placeholder="...">` door `<STTextarea v-model="beschrijving" :placeholder="..." />`. Zelfde markup en klassen, dus binnen een `STInputBox` blijven de foutranden van `.input-errors` werken. De klassen `small` en `large` worden `size`. Het veld heeft een vaste hoogte en scrolt bij langere tekst. Andere attributen (`maxlength`, `autocomplete`, `enterkeyhint`, `id`...) en native events (`blur`, `keydown`...) gaan naar de `<textarea>`.',
            },
        },
    },
} satisfies Meta<typeof STTextarea>;

export default meta;
type Story = StoryObj<typeof meta>;

// With all attributes of a textarea, the type of STTextarea is too complex for TypeScript to compare with the type of `components`
const components: Record<string, any> = { STTextarea };

const notes = 'Lisa komt elke zaterdag met de fiets.\nZe wordt om 17 uur opgehaald door haar grootouders.';
const longNotes = [
    'Lisa komt elke zaterdag met de fiets en heeft een eigen fietsslot bij.',
    'Ze wordt om 17 uur opgehaald door haar grootouders, behalve in de schoolvakanties.',
    'Tijdens het kamp slaapt ze liefst in dezelfde tent als haar zus.',
    'Ze eet vegetarisch en lust geen paprika.',
    'Bij regenweer heeft ze reservekledij in haar rugzak.',
    'Contacteer bij twijfel eerst de leiding van de kapoenen.',
].join('\n');

export const Default: Story = {
    render: args => ({
        components,
        setup: () => ({ args, value: ref('') }),
        template: '<div style="max-width: 500px"><STTextarea v-bind="args" v-model="value" /></div>',
    }),
};

export const States: Story = {
    render: () => ({
        components,
        setup: () => ({ empty: ref(''), filled: ref(notes), long: ref(longNotes), invalid: ref('Te kort') }),
        template: `
            <div style="display: grid; gap: 12px; max-width: 500px">
                <STTextarea v-model="empty" label="Leeg" placeholder="Bijvoorbeeld afspraken over ophalen" />
                <STTextarea v-model="filled" label="Ingevuld" placeholder="Opmerkingen" />
                <STTextarea v-model="long" label="Lange tekst" placeholder="Opmerkingen" />
                <STTextarea label="Uitgeschakeld" placeholder="Uitgeschakeld" disabled />
                <STTextarea :model-value="filled" label="Uitgeschakeld en ingevuld" disabled />
                <STTextarea v-model="invalid" label="Met fout" invalid />
            </div>`,
    }),
};

/** 3, 4 and 8 lines. Replaces the classes `small` and `large`. */
export const Sizes: Story = {
    render: () => ({
        components,
        setup: () => ({ small: ref(''), medium: ref(''), large: ref('') }),
        template: `
            <div style="display: grid; gap: 12px; max-width: 500px">
                <STTextarea v-model="small" size="small" label="Klein" placeholder="small: 3 regels" />
                <STTextarea v-model="medium" label="Normaal" placeholder="medium: 4 regels" />
                <STTextarea v-model="large" size="large" label="Groot" placeholder="large: 8 regels" />
            </div>`,
    }),
};

export const Focus: Story = {
    render: () => ({
        components,
        setup() {
            const textarea = useTemplateRef<InstanceType<typeof STTextarea>>('textarea');
            onMounted(() => textarea.value?.focus({ preventScroll: true }));
            return { value: ref(notes) };
        },
        template: '<div style="max-width: 500px"><STTextarea ref="textarea" v-model="value" label="Opmerkingen" placeholder="Opmerkingen" /></div>',
    }),
};

/** `maxlength` is a native attribute: the browser stops the typing. */
export const MaximumLength: Story = {
    render: () => ({
        components,
        setup: () => ({ value: ref('Hoogstens 40 tekens') }),
        template: '<div style="max-width: 500px"><STTextarea v-model="value" label="Korte opmerking" placeholder="Hoogstens 40 tekens" maxlength="40" size="small" /></div>',
    }),
};
