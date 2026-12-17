import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { computed, ref } from 'vue';
import STList from '../layout/STList.vue';
import STTitle from '../typography/STTitle.vue';
import { conditionsPlaceholder, defaultPillsPlaceholder } from '../../tests/conditionPlaceholders.ts';
import STCheckboxListItem from './STCheckboxListItem.vue';
import STCheckboxListItemDropdown from './STCheckboxListItemDropdown.vue';

const options = [
    { value: 'everyone', label: 'Voor iedereen' },
    { value: 'some', label: 'Voor sommige leden' },
    { value: 'nobody', label: 'Voor niemand' },
];

const meta = {
    title: 'Inputs/STCheckboxListItemDropdown',
    component: STCheckboxListItemDropdown,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
    args: {
        modelValue: true,
        choice: 'some',
        title: 'Optioneel',
        description: 'Leden kunnen verder zonder deze vragenlijst in te vullen.',
        dropdownLabel: 'Voor wie is deze vragenlijst optioneel?',
        options,
        disabled: false,
    },
    render: args => ({
        components: { STList, STCheckboxListItemDropdown },
        setup: () => ({ args, checked: ref(args.modelValue), choice: ref(args.choice) }),
        template: `
            <STList>
                <STCheckboxListItemDropdown v-bind="args" v-model="checked" v-model:choice="choice">
                    <template v-if="choice === 'some'" #default>
                        ${conditionsPlaceholder}
                    </template>
                </STCheckboxListItemDropdown>
            </STList>`,
    }),
} satisfies Meta<typeof STCheckboxListItemDropdown<string>>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The dropdown sits on the right. On a phone it moves below the text at full width. */
export const On: Story = {};

/** The dropdown only shows while the checkbox is on. */
export const Off: Story = {
    args: { modelValue: false },
};

export const Disabled: Story = {
    args: { disabled: true, choice: 'everyone' },
};

function setupBlock(deviate: boolean | null) {
    const deviating = ref(deviate ?? true);
    const onlySome = ref(deviate === null);
    const optional = ref<string>(deviate === null ? 'some' : 'everyone');
    const optionalChecked = computed({
        get: () => optional.value !== 'nobody',
        set: (value: boolean) => {
            optional.value = value ? 'everyone' : 'nobody';
        },
    });
    return { deviating, onlySome, optional, optionalChecked, options, showDeviate: deviate !== null };
}

const blockTemplate = `
    <STTitle :level="2">Wanneer vragen we dit?</STTitle>
    <p v-if="!showDeviate" class="style-description">Standaard krijgt iedereen deze vragenlijst en is ze verplicht.</p>
    <STList>
        <STCheckboxListItem v-if="showDeviate" v-model="deviating" title="Afwijken van de standaardinstelling">
            <template #footer>
                ${defaultPillsPlaceholder}
            </template>
        </STCheckboxListItem>
        <STCheckboxListItem v-model="onlySome" title="Enkel voor sommige leden" description="Andere leden krijgen deze vragenlijst niet te zien." :disabled="!deviating">
            ${conditionsPlaceholder}
        </STCheckboxListItem>
        <STCheckboxListItemDropdown
            v-model="optionalChecked"
            v-model:choice="optional"
            title="Optioneel"
            description="Leden kunnen verder zonder deze vragenlijst in te vullen."
            dropdown-label="Voor wie is deze vragenlijst optioneel?"
            :options="options"
            :disabled="!deviating"
        >
            <template v-if="optional === 'some'" #default>
                ${conditionsPlaceholder}
            </template>
        </STCheckboxListItemDropdown>
    </STList>`;

/** The whole "Wanneer vragen we dit?" block of a questionnaire. "Voor niemand" turns the Optioneel checkbox off. */
export const QuestionnaireBlock: Story = {
    render: () => ({
        components: { STList, STTitle, STCheckboxListItem, STCheckboxListItemDropdown },
        setup: () => setupBlock(null),
        template: blockTemplate,
    }),
};

/** For member data, both checkboxes only work after turning on "Afwijken van de standaardinstelling". */
export const MemberDataBlock: Story = {
    render: () => ({
        components: { STList, STTitle, STCheckboxListItem, STCheckboxListItemDropdown },
        setup: () => setupBlock(false),
        template: blockTemplate,
    }),
};
