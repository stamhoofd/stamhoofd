import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STDropdown from './STDropdown.vue';
import STFilterPill from './STFilterPill.vue';

const meta = {
    title: 'Inputs/STDropdown',
    component: STDropdown,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
    args: { modelValue: 'some', disabled: false, label: 'Voor wie is deze vragenlijst optioneel?', size: 'medium', width: 'default' },
    render: args => ({
        components: { STDropdown },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: `
            <STDropdown v-bind="args" v-model="value">
                <option value="everyone">Voor iedereen</option>
                <option value="some">Voor sommige leden</option>
                <option value="nobody">Voor niemand</option>
            </STDropdown>`,
    }),
} satisfies Meta<typeof STDropdown>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Disabled: Story = {
    args: { disabled: true },
};

/** The dropdown between two filter pills of the given size. */
function betweenPills(pillSize: 'medium' | 'large'): Story['render'] {
    return args => ({
        components: { STDropdown, STFilterPill },
        setup: () => ({ args, value: ref(args.modelValue), pillSize }),
        template: `
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px;">
                <STFilterPill :size="pillSize" icon="group" name="Leeftijdsgroep" operator="is" value="Givers, Jins, Leiding" />
                <STDropdown v-bind="args" v-model="value">
                    <option value="and">en</option>
                    <option value="or">of</option>
                </STDropdown>
                <STFilterPill :size="pillSize" icon="history" name="Leeftijd" operator="≥" value="18" />
            </div>`,
    });
}

/** 28 px high, for the en/of choice between medium pills. On phones the font stays 16 px so iOS does not zoom. */
export const Small: Story = {
    args: { size: 'small', modelValue: 'and', label: 'En of of' },
    render: betweenPills('medium'),
};

/** 40 px high, for the en/of choice between large pills, such as on a phone. */
export const Large: Story = {
    args: { size: 'large', modelValue: 'and', label: 'En of of' },
    render: betweenPills('large'),
};

/** Fills the width of its container, also in a flex row. */
export const FullWidth: Story = {
    args: { width: 'full' },
    render: args => ({
        components: { STDropdown },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: `
            <div style="display: flex; gap: 8px;">
                <STDropdown v-bind="args" v-model="value">
                    <option value="everyone">Voor iedereen</option>
                    <option value="some">Voor sommige leden</option>
                    <option value="nobody">Voor niemand</option>
                </STDropdown>
            </div>`,
    }),
};

export const SmallFullWidth: Story = {
    args: { size: 'small', width: 'full' },
    render: FullWidth.render,
};

export const LargeFullWidth: Story = {
    args: { size: 'large', width: 'full' },
    render: FullWidth.render,
};

/** Options with a description and an icon open in a menu, and in a bottom sheet on phones. */
export const WithOptions: Story = {
    args: {
        size: 'small',
        modelValue: 'main',
        label: 'Standaardprofiel',
        options: [
            { value: 'main', label: 'Demovereniging', description: 'www.demovereniging.be · Geverifieerd', icon: 'success', iconVariant: 'success' },
            { value: 'webshop', label: 'Webshop', description: 'webshop.demovereniging.be · Wacht op verificatie', icon: 'clock' },
            { value: 'old', label: 'Oude website', description: 'oud.demovereniging.be · Geblokkeerd', icon: 'canceled', iconVariant: 'error' },
        ],
    },
    render: args => ({
        components: { STDropdown },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: '<div style="display: flex;"><STDropdown v-bind="args" v-model="value" /></div>',
    }),
};

/** While the value is none of the options, such as before the first choice. */
export const WithPlaceholder: Story = {
    args: { ...WithOptions.args, modelValue: null, placeholder: 'Kies een profiel' },
    render: WithOptions.render,
};

export const WithOptionsDisabled: Story = {
    args: { ...WithOptions.args, disabled: true },
    render: WithOptions.render,
};

/** small in the right slot of a list row, the size for dropdowns next to the text of a row. */
export const InListItem: Story = {
    render: () => ({
        components: { STDropdown, STList, STListItem },
        setup: () => ({ optional: ref('everyone'), column: ref('b') }),
        template: `
            <STList>
                <STListItem data-testid="one-line">
                    <h3 class="style-title-list">Optioneel</h3>
                    <template #right>
                        <STDropdown v-model="optional" size="small" label="Voor wie?">
                            <option value="everyone">Voor iedereen</option>
                            <option value="some">Voor sommige leden</option>
                        </STDropdown>
                    </template>
                </STListItem>
                <STListItem data-testid="two-lines">
                    <h3 class="style-title-list">E-mailadres</h3>
                    <p class="style-description-small">De kolom met het e-mailadres van het lid</p>
                    <template #right>
                        <STDropdown v-model="column" size="small" label="Kolom">
                            <option value="a">Kolom A</option>
                            <option value="b">Kolom B</option>
                        </STDropdown>
                    </template>
                </STListItem>
                <STListItem>
                    <h3 class="style-title-list">Zonder keuzelijst</h3>
                </STListItem>
            </STList>`,
    }),
};

/** Looks like a filter pill and is as wide as the selected option. */
export const Pill: Story = {
    args: { variant: 'pill', size: 'small', modelValue: 'some', label: 'Tarief' },
};

export const PillDisabled: Story = {
    args: { variant: 'pill', size: 'small', modelValue: 'some', label: 'Tarief', disabled: true },
};

/** A long option is cut off with an ellipsis when the pill does not fit. */
export const PillLongText: Story = {
    args: { variant: 'pill', size: 'small', modelValue: 'long', label: 'Tarief' },
    render: args => ({
        components: { STDropdown },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: `
            <div style="width: 200px">
                <STDropdown v-bind="args" v-model="value">
                    <option value="long">Tarief voor het tweede en volgende kind uit hetzelfde gezin (€ 40)</option>
                    <option value="short">Eerste kind (€ 50)</option>
                </STDropdown>
            </div>`,
    }),
};

/** The pill variant below the title of a list row, like the filter pills of a questionnaire. */
export const PillInListItem: Story = {
    render: () => ({
        components: { STDropdown, STFilterPill, STList, STListItem },
        setup: () => ({ price: ref('first'), bus: ref('bus') }),
        template: `
            <STList>
                <STListItem>
                    <h3 class="style-title-list">Lid met een tarief</h3>
                    <div style="padding-top: 6px">
                        <STDropdown v-model="price" variant="pill" size="small" label="Tarief">
                            <option value="first">Eerste kind (€ 50)</option>
                            <option value="second">Tweede kind (€ 40)</option>
                        </STDropdown>
                    </div>
                </STListItem>
                <STListItem>
                    <h3 class="style-title-list">Lid met een keuzemenu</h3>
                    <div style="padding-top: 6px">
                        <STDropdown v-model="bus" variant="pill" size="small" label="Bus">
                            <option value="bus">Met de bus (€ 10)</option>
                            <option value="self">Zelf brengen</option>
                        </STDropdown>
                    </div>
                </STListItem>
                <STListItem>
                    <h3 class="style-title-list">Vragenlijst</h3>
                    <div style="padding-top: 6px">
                        <STFilterPill size="small" icon="group" name="Leeftijdsgroep" operator="is" value="Welpen" readonly />
                    </div>
                </STListItem>
            </STList>`,
    }),
};
