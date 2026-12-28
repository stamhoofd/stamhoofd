import STIcon from '#typography/STIcon.vue';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { onMounted, ref, useTemplateRef } from 'vue';
import STButton from '../actions/STButton.vue';
import STInput from './STInput.vue';

const meta = {
    title: 'Inputs/STInput',
    component: STInput,
    tags: ['autodocs'],
    args: { label: 'Naam', placeholder: 'Naam' },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Vervangt `<input v-model="naam" class="input" type="text" :placeholder="...">` door `<STInput v-model="naam" :placeholder="..." />`. Zelfde markup en klassen, dus binnen een `STInputBox` blijven de foutranden van `.input-errors` werken. Voor getallen: `inputmode="numeric"` of `"decimal"`, zoals de bestaande getalvelden. Andere attributen (`autocomplete`, `enterkeyhint`, `name`...) en native events (`blur`, `keydown`...) gaan naar de `<input>`. `prefix` en `suffix` tonen vaste tekst in het veld die niet bij de waarde hoort, zoals `PrefixInput` en `SuffixInput`.',
            },
        },
    },
} satisfies Meta<typeof STInput>;

export default meta;
type Story = StoryObj<typeof meta>;

// With all attributes of an input, the type of STInput is too complex for TypeScript to compare with the type of `components`
const components: Record<string, any> = { STInput };

export const Default: Story = {
    render: args => ({
        components,
        setup: () => ({ args, value: ref('') }),
        template: '<STInput v-bind="args" v-model="value" />',
    }),
};

export const States: Story = {
    render: () => ({
        components,
        setup: () => ({ empty: ref(''), filled: ref('Lisa Peeters'), long: ref('Lisa Marie Josephine Peeters-Vandenbroucke van der Velde'), invalid: ref('lisa@') }),
        template: `
            <div style="display: grid; gap: 12px; max-width: 315px">
                <STInput v-model="empty" label="Leeg" placeholder="Voornaam" />
                <STInput v-model="filled" label="Ingevuld" placeholder="Naam" />
                <STInput v-model="long" label="Lange waarde" placeholder="Naam" />
                <STInput label="Uitgeschakeld" placeholder="Uitgeschakeld" disabled />
                <STInput model-value="Lisa Peeters" label="Uitgeschakeld en ingevuld" disabled />
                <STInput v-model="invalid" label="E-mailadres" type="email" invalid />
            </div>`,
    }),
};

export const Focus: Story = {
    render: () => ({
        components,
        setup() {
            const input = useTemplateRef<InstanceType<typeof STInput>>('input');
            onMounted(() => input.value?.focus({ preventScroll: true }));
            return { value: ref('') };
        },
        template: '<div style="max-width: 315px"><STInput ref="input" v-model="value" label="Naam" placeholder="Naam" /></div>',
    }),
};

export const Keyboards: Story = {
    render: () => ({
        components,
        setup: () => ({ email: ref(''), phone: ref(''), amount: ref(''), url: ref('') }),
        template: `
            <div style="display: grid; gap: 12px; max-width: 315px">
                <STInput v-model="email" type="email" label="E-mailadres" placeholder="naam@voorbeeld.be" />
                <STInput v-model="phone" type="tel" label="Telefoonnummer" placeholder="0470 12 34 56" />
                <STInput v-model="amount" inputmode="decimal" label="Bedrag" placeholder="0,00" />
                <STInput v-model="url" type="url" label="Website" placeholder="https://" />
            </div>`,
    }),
};

export const Borderless: Story = {
    render: () => ({
        components: { ...components, STIcon },
        setup: () => ({ queries: ref(['', 'kapoenen']) }),
        template: `
            <div style="display: grid; gap: 12px; max-width: 315px">
                <div v-for="(_, index) in queries" :key="index" style="display: flex; align-items: center; gap: 10px; padding: 0 14px; border: 1px solid var(--color-gray-2, #e5e5e5); border-radius: 8px">
                    <STIcon name="search" size="small" />
                    <STInput v-model="queries[index]" type="search" variant="borderless" label="Zoeken" placeholder="Zoeken" />
                </div>
                <div style="padding: 0 14px; border: 1px solid var(--color-gray-2, #e5e5e5); border-radius: 8px">
                    <STInput variant="borderless" label="Uitgeschakeld" placeholder="Uitgeschakeld" disabled />
                </div>
            </div>`,
    }),
};

/** Fixed text in the field that is not part of the value. A click on it places the cursor in the field. */
export const PrefixAndSuffix: Story = {
    render: () => ({
        components,
        setup: () => ({ empty: ref(''), link: ref('wafelbak'), name: ref('Kapoenen'), both: ref('12'), long: ref('kerstmarkt-2026'), invalid: ref('wafel bak') }),
        template: `
            <div style="display: grid; gap: 12px; max-width: 340px">
                <STInput v-model="empty" label="Link, leeg" prefix="voorbeeld.stamhoofd.shop/" placeholder="bv. wafelbak" />
                <STInput v-model="link" label="Link" prefix="voorbeeld.stamhoofd.shop/" placeholder="bv. wafelbak" />
                <STInput v-model="name" label="Naam in het Nederlands" suffix="NL" placeholder="Naam" />
                <STInput v-model="both" label="Hoogte" inputmode="numeric" prefix="± " suffix="cm" placeholder="0" />
                <STInput v-model="long" label="Lange vaste tekst" prefix="inschrijvingen.scoutsenmeisjesgidsenvoorbeeld.be/" placeholder="bv. wafelbak" />
                <STInput model-value="wafelbak" label="Uitgeschakeld" prefix="voorbeeld.stamhoofd.shop/" disabled />
                <STInput v-model="invalid" label="Met fout" prefix="voorbeeld.stamhoofd.shop/" invalid />
            </div>`,
    }),
};

/** Small buttons in the field, such as one that clears it. */
export const Actions: Story = {
    render: () => ({
        components: { ...components, STButton },
        setup: () => ({ value: ref('Kapoenen') }),
        template: `
            <div style="max-width: 340px">
                <STInput v-model="value" label="Naam">
                    <template v-if="value" #actions>
                        <STButton variant="icon" size="small" icon="close" label="Wissen" @click="value = ''" />
                    </template>
                </STInput>
            </div>`,
    }),
};
