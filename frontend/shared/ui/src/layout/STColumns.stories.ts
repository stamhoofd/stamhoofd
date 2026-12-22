import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STDropdown from '../inputs/STDropdown.vue';
import STInput from '../inputs/STInput.vue';
import STColumns from './STColumns.vue';

const meta = {
    title: 'Layout/STColumns',
    component: STColumns,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Columns of equal width for form fields that belong together, such as a first and last name. It replaces `<div class="split-inputs">`.',
                    '',
                    'Every direct child is a column of at least 200 px. Columns that do not fit move to the next row, and on screens narrower than 700 px all columns stack.',
                    '',
                    'It only sets the room between columns: the fields keep their own vertical spacing. The `option` modifier of `split-inputs` (7 px above fields below the text of a list row) has no prop, because the parent decides that spacing, such as the default slot of an `STCheckboxListItem`.',
                ].join('\n'),
            },
        },
    },
} satisfies Meta<typeof STColumns>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TwoColumns: Story = {
    render: () => ({
        components: { STColumns, STInput },
        setup: () => ({ firstName: ref('Lotte'), lastName: ref('Peeters') }),
        template: `
            <STColumns>
                <STInput v-model="firstName" label="Voornaam" placeholder="Voornaam" />
                <STInput v-model="lastName" label="Achternaam" placeholder="Achternaam" />
            </STColumns>`,
    }),
};

export const ThreeColumns: Story = {
    render: () => ({
        components: { STColumns, STInput, STDropdown },
        setup: () => ({ street: ref('Kerkstraat 12'), postalCode: ref('9000'), country: ref('BE') }),
        template: `
            <STColumns>
                <STInput v-model="street" label="Straat en huisnummer" placeholder="Straat en huisnummer" />
                <STInput v-model="postalCode" label="Postcode" placeholder="Postcode" inputmode="numeric" />
                <STDropdown v-model="country" label="Land" width="full">
                    <option value="BE">België</option>
                    <option value="NL">Nederland</option>
                </STDropdown>
            </STColumns>`,
    }),
};

export const Phone: Story = {
    ...TwoColumns,
    globals: { viewport: { value: 'phone', isRotated: false } },
};
