import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { computed, ref } from 'vue';
import STList from '../layout/STList.vue';
import STTitle from '../typography/STTitle.vue';
import STCheckboxListItem from './STCheckboxListItem.vue';
import STDropdown from './STDropdown.vue';

// The condition list (STA-1768) does not exist yet
const conditionsPlaceholder = '<div style="padding: 10px 12px; border: 1px dashed currentColor; border-radius: 8px; opacity: 0.5;">Voorwaarden</div>';
const pill = 'display: inline-block; margin-right: 6px; padding: 2px 10px; border: 1px solid currentColor; border-radius: 12px; font-size: 14px; opacity: 0.6;';
const defaultPillsPlaceholder = `<div><span style="${pill}">Leeftijd ≥ 18</span><span style="${pill}">Optioneel</span></div>`;

const meta = {
    title: 'Inputs/STCheckboxListItem',
    component: STCheckboxListItem,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
    args: {
        modelValue: false,
        title: 'Enkel voor sommige leden',
        description: 'Andere leden krijgen deze vragenlijst niet te zien.',
        disabled: false,
    },
    render: args => ({
        components: { STList, STCheckboxListItem },
        setup: () => ({ args, checked: ref(args.modelValue) }),
        template: `
            <STList>
                <STCheckboxListItem v-bind="args" v-model="checked">
                    ${conditionsPlaceholder}
                </STCheckboxListItem>
            </STList>`,
    }),
} satisfies Meta<typeof STCheckboxListItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Off: Story = {};

/** The content in the default slot only shows while the checkbox is on. */
export const OnWithContent: Story = {
    args: { modelValue: true },
};

export const Disabled: Story = {
    args: { disabled: true },
};

export const DisabledOn: Story = {
    args: { modelValue: true, disabled: true },
};

export const WithoutDescription: Story = {
    args: { modelValue: true, description: undefined },
};

/** A dropdown without a label in the right slot. On a phone it moves below the text at full width. */
export const WithDropdown: Story = {
    args: {
        modelValue: true,
        title: 'Optioneel',
        description: 'Leden kunnen verder zonder deze vragenlijst in te vullen.',
    },
    render: args => ({
        components: { STList, STCheckboxListItem, STDropdown },
        setup: () => ({ args, checked: ref(args.modelValue), value: ref('some') }),
        template: `
            <STList>
                <STCheckboxListItem v-bind="args" v-model="checked">
                    <template #right>
                        <STDropdown v-model="value" label="Voor wie is deze vragenlijst optioneel?" :disabled="args.disabled">
                            <option value="everyone">Voor iedereen</option>
                            <option value="some">Voor sommige leden</option>
                            <option value="nobody">Voor niemand</option>
                        </STDropdown>
                    </template>
                    <template v-if="value === 'some'" #default>
                        ${conditionsPlaceholder}
                    </template>
                </STCheckboxListItem>
            </STList>`,
    }),
};

/** The footer slot is always visible, also while the checkbox is off, e.g. the default setting as read-only pills. */
export const WithFooter: Story = {
    args: { title: 'Afwijken van de standaardinstelling', description: undefined },
    render: args => ({
        components: { STList, STCheckboxListItem },
        setup: () => ({ args, checked: ref(args.modelValue) }),
        template: `
            <STList>
                <STCheckboxListItem v-bind="args" v-model="checked">
                    ${conditionsPlaceholder}
                    <template #footer>
                        ${defaultPillsPlaceholder}
                    </template>
                </STCheckboxListItem>
            </STList>`,
    }),
};

export const WithDropdownDisabled: Story = {
    args: { ...WithDropdown.args, disabled: true },
    render: WithDropdown.render,
};

function setupBlock(deviate: boolean | null) {
    const deviating = ref(deviate ?? true);
    const onlySome = ref(deviate === null);
    const optional = ref<'everyone' | 'some' | 'nobody'>(deviate === null ? 'some' : 'everyone');
    const optionalChecked = computed({
        get: () => optional.value !== 'nobody',
        set: (value: boolean) => {
            optional.value = value ? 'everyone' : 'nobody';
        },
    });
    return { deviating, onlySome, optional, optionalChecked, showDeviate: deviate !== null };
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
        <STCheckboxListItem v-model="optionalChecked" title="Optioneel" description="Leden kunnen verder zonder deze vragenlijst in te vullen." :disabled="!deviating">
            <template #right>
                <STDropdown v-model="optional" label="Voor wie is deze vragenlijst optioneel?" :disabled="!deviating">
                    <option value="everyone">Voor iedereen</option>
                    <option value="some">Voor sommige leden</option>
                    <option value="nobody">Voor niemand</option>
                </STDropdown>
            </template>
            <template v-if="optional === 'some'" #default>
                ${conditionsPlaceholder}
            </template>
        </STCheckboxListItem>
    </STList>`;

/** The whole "Wanneer vragen we dit?" block of a questionnaire. "Voor niemand" turns the Optioneel checkbox off. */
export const QuestionnaireBlock: Story = {
    render: () => ({
        components: { STList, STTitle, STCheckboxListItem, STDropdown },
        setup: () => setupBlock(null),
        template: blockTemplate,
    }),
};

/** For member data, both checkboxes only work after turning on "Afwijken van de standaardinstelling". */
export const MemberDataBlock: Story = {
    render: () => ({
        components: { STList, STTitle, STCheckboxListItem, STDropdown },
        setup: () => setupBlock(false),
        template: blockTemplate,
    }),
};
