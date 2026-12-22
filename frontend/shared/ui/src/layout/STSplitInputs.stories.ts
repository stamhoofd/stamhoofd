import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STDropdown from '../inputs/STDropdown.vue';
import STInput from '../inputs/STInput.vue';
import STSplitInputs from './STSplitInputs.vue';

const meta = {
    title: 'Layout/STSplitInputs',
    component: STSplitInputs,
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
                    'It only sets the 20 px between columns and adds no room above or below a field: a field with a label brings that itself (10 px, as `STInputBox` does), so stacked fields keep their distance. Bare inputs would touch when they stack. The `option` modifier of `split-inputs` (7 px above fields below the text of a list row) has no prop, because the parent decides that spacing, such as the default slot of an `STCheckboxListItem`.',
                ].join('\n'),
            },
        },
    },
} satisfies Meta<typeof STSplitInputs>;

export default meta;
type Story = StoryObj<typeof meta>;

// With all attributes of an input, the type of STInput is too complex for TypeScript to compare with the type of `components`
const components: Record<string, any> = { STSplitInputs, STInput, STDropdown };

// The div around each field stands in for the room of a field with a label, until the input box lives in this package
export const TwoColumns: Story = {
    render: () => ({
        components,
        template: `
            <STSplitInputs>
                <div style="padding: 10px 0"><STInput model-value="Lotte" label="Voornaam" placeholder="Voornaam" /></div>
                <div style="padding: 10px 0"><STInput model-value="Peeters" label="Achternaam" placeholder="Achternaam" /></div>
            </STSplitInputs>`,
    }),
};

export const ThreeColumns: Story = {
    render: () => ({
        components,
        template: `
            <STSplitInputs>
                <div style="padding: 10px 0"><STInput model-value="Kerkstraat 12" label="Straat en huisnummer" placeholder="Straat en huisnummer" /></div>
                <div style="padding: 10px 0"><STInput model-value="9000" label="Postcode" placeholder="Postcode" inputmode="numeric" /></div>
                <div style="padding: 10px 0">
                    <STDropdown model-value="BE" label="Land" width="full">
                        <option value="BE">België</option>
                        <option value="NL">Nederland</option>
                    </STDropdown>
                </div>
            </STSplitInputs>`,
    }),
};

export const Phone: Story = {
    ...TwoColumns,
    globals: { viewport: { value: 'phone', isRotated: false } },
};
