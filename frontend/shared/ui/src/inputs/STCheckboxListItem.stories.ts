import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STList from '../layout/STList.vue';
import STListItemDetail from '../typography/STListItemDetail.vue';
import { conditionsPlaceholder, defaultPillsPlaceholder } from '../../tests/conditionPlaceholders.ts';
import STCheckboxListItem from './STCheckboxListItem.vue';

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

/** The right slot works like that of STListItem: it stays next to the text, also on a phone. For a dropdown, use STCheckboxListItemDropdown. */
export const WithRight: Story = {
    args: { modelValue: true, title: 'Leiding', description: 'Krijgt een melding bij elke nieuwe inschrijving.' },
    render: args => ({
        components: { STList, STCheckboxListItem, STListItemDetail },
        setup: () => ({ args, checked: ref(args.modelValue) }),
        template: `
            <STList>
                <STCheckboxListItem v-bind="args" v-model="checked">
                    <template #right><STListItemDetail label="12 leden" /></template>
                    ${conditionsPlaceholder}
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
