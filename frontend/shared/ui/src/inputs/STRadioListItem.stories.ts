import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STList from '../layout/STList.vue';
import STTag from '../typography/STTag.vue';
import { conditionsPlaceholder, defaultPillsPlaceholder } from '../../tests/conditionPlaceholders.ts';
import STRadioListItem from './STRadioListItem.vue';

const meta = {
    title: 'Inputs/STRadioListItem',
    component: STRadioListItem,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
    args: {
        value: 'closed',
        name: 'status',
        title: 'Gesloten',
        description: 'Niemand kan inschrijven.',
        disabled: false,
    },
    render: args => ({
        components: { STList, STRadioListItem },
        setup: () => ({ args, selected: ref('date') }),
        template: `
            <STList>
                <STRadioListItem v-bind="args" v-model="selected" />
                <STRadioListItem v-model="selected" value="date" :name="args.name" title="Openen op een datum" description="De inschrijvingen gaan automatisch open." :disabled="args.disabled" />
                <STRadioListItem v-model="selected" value="open" :name="args.name" title="Open" :disabled="args.disabled" />
            </STList>`,
    }),
} satisfies Meta<typeof STRadioListItem<string>>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The whole row selects. The rows share a name, so Tab stops once at the list and the arrow keys move the selection. */
export const Default: Story = {};

export const Phone: Story = {
    globals: { viewport: { value: 'phone' } },
};

export const Disabled: Story = {
    args: { disabled: true },
};

/** The content in the default slot only shows while the row is selected. */
export const SelectedWithContent: Story = {
    render: () => ({
        components: { STList, STRadioListItem },
        setup: () => ({ selected: ref('date') }),
        template: `
            <STList>
                <STRadioListItem v-model="selected" value="closed" name="content" title="Gesloten" description="Niemand kan inschrijven." />
                <STRadioListItem v-model="selected" value="date" name="content" title="Openen op een datum" description="De inschrijvingen gaan automatisch open.">
                    ${conditionsPlaceholder}
                </STRadioListItem>
            </STList>`,
    }),
};

/** The right slot works like that of STListItem. Text and tags in it select the row, buttons keep their own click. */
export const WithRight: Story = {
    render: () => ({
        components: { STList, STRadioListItem, STTag },
        setup: () => ({ selected: ref('takeout') }),
        template: `
            <STList>
                <STRadioListItem v-model="selected" value="takeout" name="right" title="Afhalen: Lokaal Demostraat" description="Zaterdag tussen 10:00 en 12:00">
                    <template #right><STTag label="Nog 12 plaatsen" /></template>
                </STRadioListItem>
                <STRadioListItem v-model="selected" value="delivery" name="right" title="Leveren aan huis" description="Zondag tussen 14:00 en 18:00">
                    <template #right><STTag label="Nog 3 plaatsen" /></template>
                </STRadioListItem>
            </STList>`,
    }),
};

/** The footer slot is always visible, also while another row is selected. */
export const WithFooter: Story = {
    render: () => ({
        components: { STList, STRadioListItem },
        setup: () => ({ selected: ref('default') }),
        template: `
            <STList>
                <STRadioListItem v-model="selected" value="default" name="footer" title="Standaardinstelling">
                    <template #footer>${defaultPillsPlaceholder}</template>
                </STRadioListItem>
                <STRadioListItem v-model="selected" value="custom" name="footer" title="Afwijken van de standaardinstelling">
                    ${conditionsPlaceholder}
                </STRadioListItem>
            </STList>`,
    }),
};

/** A description keeps its line breaks. */
export const LongContent: Story = {
    render: () => ({
        components: { STList, STRadioListItem },
        setup: () => ({
            selected: ref('company'),
            description: 'BE 0123 456 789\nDemostraat 12, 9000 Gent\nadministratie@voorbeeld.test',
        }),
        template: `
            <STList>
                <STRadioListItem v-model="selected" value="company" name="long" title="Vereniging voor jeugdwerking en vrijetijdsbesteding van de Demostraat en omstreken vzw" :description="description" />
                <STRadioListItem v-model="selected" value="private" name="long" title="Particulier" description="Je ontvangt een betaalbewijs op naam, zonder btw-nummer of ondernemingsnummer, dat je niet kan gebruiken voor de boekhouding van een onderneming." />
            </STList>`,
    }),
};
