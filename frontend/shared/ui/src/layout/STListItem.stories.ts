import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STListItemArrow from './STListItemArrow.vue';
import STListItemTitle from './STListItemTitle.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STTag from '../typography/STTag.vue';
import STThumbnail from '../typography/STThumbnail.vue';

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
        components: { STListItem, STListItemArrow, STListItemTitle, STSecondaryText },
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
        components: { STListItem, STListItemArrow, STListItemTitle, STSecondaryText },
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
        components: { STListItem, STListItemArrow, STListItemTitle, STSecondaryText },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <template #left><span class="icon group" /></template>
                <STListItemTitle title="Welpen" />
                <STSecondaryText label="24 leden" />
                <template #right><span class="style-tag">Volzet</span></template>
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
        components: { STListItem, STListItemArrow, STListItemTitle, STSecondaryText },
        setup: () => ({ args }),
        template: `
            <STListItem v-bind="args">
                <STListItemTitle title="Welpen" />
                <STSecondaryText label="24 leden" />
                <template #right><span class="style-tag">Volzet</span></template>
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
