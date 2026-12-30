import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STDefinitionList from '../typography/STDefinitionList.vue';
import STDefinitionListItem from '../typography/STDefinitionListItem.vue';
import STIcon from '../typography/STIcon.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STTag from '../typography/STTag.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STListItemArrow from './STListItemArrow.vue';
import STListItemTitle from './STListItemTitle.vue';

const meta = {
    title: 'Layout/STListItem',
    component: STListItem,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
    },
    args: {
        selectable: false,
        disabled: false,
        leftAlign: 'top',
        rightLayout: 'default',
    },
    decorators: [
        () => ({ components: { STList }, template: '<STList><story /></STList>' }),
    ],
} satisfies Meta<typeof STListItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: args => ({
        components: { STListItem, STListItemTitle, STSecondaryText },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <STListItemTitle title="Kapoenen" />
                <STSecondaryText label="6 - 8 jaar" />
            </STListItem>`,
    }),
};

/** Renders a button with a hover state, e.g. to open a detail view. */
export const Selectable: Story = {
    args: {
        selectable: true,
    },
    render: args => ({
        components: { STListItem, STListItemArrow, STListItemTitle },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <STListItemTitle title="Kapoenen" />
                <template #right><STListItemArrow /></template>
            </STListItem>`,
    }),
};

export const WithLeftAndRight: Story = {
    render: args => ({
        components: { STIcon, STListItem, STListItemTitle, STSecondaryText, STTag },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <template #left><STIcon name="group" /></template>
                <STListItemTitle title="Welpen" />
                <STSecondaryText label="24 leden" />
                <template #right><STTag icon="group" label="Volzet" /></template>
            </STListItem>`,
    }),
};

export const Disabled: Story = {
    args: {
        selectable: true,
        disabled: true,
    },
    render: Selectable.render,
};

/** The footer sits below the text and the right slot, over the full width of the row. */
export const WithFooter: Story = {
    render: args => ({
        components: { STListItem, STListItemTitle, STSecondaryText, STTag },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <STListItemTitle title="Welpen" />
                <STSecondaryText label="24 leden" />
                <template #right><STTag icon="group" label="Volzet" /></template>
                <template #footer><STSecondaryText label="Nog 3 leden op de wachtlijst." /></template>
            </STListItem>`,
    }),
};

/** Centers the left slot in the row instead of beside the first line, such as a thumbnail next to a title with descriptions. Replaces the `left-center` class. */
export const LeftCenter: Story = {
    args: {
        leftAlign: 'center',
    },
    render: args => ({
        components: { STListItem, STListItemTitle, STSecondaryText, STThumbnail },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <template #left><STThumbnail initials="WE" size="large" /></template>
                <STListItemTitle title="Welpen" />
                <STSecondaryText label="8 - 11 jaar" />
                <STSecondaryText label="24 leden" />
            </STListItem>`,
    }),
};

/** One row between the sections of a view, for an important function that opens another screen. */
export const OpensScreen: Story = {
    args: {
        selectable: true,
        leftAlign: 'center',
    },
    render: args => ({
        components: { STIcon, STListItem, STListItemArrow, STListItemTitle },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <template #left><STIcon name="eye" /></template>
                <STListItemTitle title="Inloggen als deze beheerder" />
                <template #right><STListItemArrow /></template>
            </STListItem>`,
    }),
};

/** Places the items of the right slot side by side with space between them. Replaces the `right-stack` class. */
export const RightStack: Story = {
    args: {
        selectable: true,
        rightLayout: 'stack',
    },
    render: args => ({
        components: { STListItem, STListItemArrow, STListItemTitle, STSecondaryText, STTag },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <STListItemTitle title="Welpen" />
                <STSecondaryText label="24 leden" />
                <template #right>
                    <STTag icon="clock" variant="warning" label="Wachtlijst" />
                    <STListItemArrow />
                </template>
            </STListItem>`,
    }),
};

/**
 * A row that is not selectable as a whole, but tracks its own pressed state (such as `STCheckboxListItem` with
 * `usePressed`), passes it to `pressed`. While true, the row shows the darker background of a pressed selectable row.
 */
export const Pressed: Story = {
    args: {
        pressed: true,
    },
    render: Default.render,
};

/** On phones, `smartphoneLeft: 'inline'` puts a large thumbnail before the title, so the details below it get the full width. */
export const InlineLeftOnPhone: Story = {
    args: {
        rightAlign: 'top',
        smartphoneLeft: 'inline',
    },
    globals: { viewport: { value: 'phone' } },
    render: args => ({
        components: { STDefinitionList, STDefinitionListItem, STListItem, STListItemTitle, STThumbnail },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <template #left><STThumbnail icon="card" size="large" badge="success" badge-variant="success" /></template>
                <STListItemTitle title="Demovereniging" suffix="acct_demo" bold />
                <STDefinitionList size="small">
                    <STDefinitionListItem label="Rekening" value="•••• 1234 (Demobank)" />
                    <STDefinitionListItem label="Uitbetaling" value="€ 1.234,50 wordt uitbetaald rond 28 december" />
                </STDefinitionList>
            </STListItem>`,
    }),
};

/** A title without a description stays next to the first line of the right slot. */
export const TextAtTheTop: Story = {
    name: 'Text at the top',
    args: { textAlign: 'top', rightAlign: 'top' },
    render: args => ({
        components: { STListItem, STListItemTitle, STSecondaryText },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <STListItemTitle title="Kapoenen" />
                <template #right><STSecondaryText label="24 leden\n3 leiding\n1 wachtlijst" /></template>
            </STListItem>`,
    }),
};
