import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STButton from '../actions/STButton.vue';
import STButtonBar from './STButtonBar.vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';

const meta = {
    title: 'Layout/STButtonBar',
    component: STButtonBar,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'A row of buttons below the content they belong to, such as a list or a text. It replaces `<p class="style-button-bar">` (also on a `div` or `footer`).',
                    '',
                    'Pass `STButton`s through the slot. The primary button is the first one, or the last one with `align="right"` (which replaces the `right-align` class), so it sits at the side the bar is aligned to. Buttons that do not fit move to the next row.',
                    '',
                    'Use `STToolbar` (the `toolbar-right` slot of `STView`) for the actions that complete a whole view, such as saving.',
                ].join('\n'),
            },
        },
    },
    args: { align: 'left', size: 'medium' },
    argTypes: {
        align: { control: 'inline-radio', options: ['left', 'right'] },
        size: { control: 'inline-radio', options: ['small', 'medium'] },
    },
} satisfies Meta<typeof STButtonBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OneButton: Story = {
    render: args => ({
        components: { STButtonBar, STButton },
        setup: () => ({ args }),
        template: `
            <STButtonBar v-bind="args">
                <STButton variant="text" icon="add">Groep toevoegen</STButton>
            </STButtonBar>`,
    }),
};

export const TwoButtons: Story = {
    render: args => ({
        components: { STButtonBar, STButton },
        setup: () => ({ args }),
        template: `
            <STButtonBar v-bind="args">
                <STButton variant="primary" icon="add">Lid inschrijven</STButton>
                <STButton variant="text" icon="book" href="https://www.stamhoofd.be/docs">Documentatie</STButton>
            </STButtonBar>`,
    }),
};

const threeButtons = `
    <STButton variant="primary">Gegevens aanvullen</STButton>
    <STButton variant="text" icon="external">Open dashboard</STButton>
    <STButton variant="text" icon="trash">Verwijderen</STButton>`;

export const ThreeButtons: Story = {
    render: args => ({
        components: { STButtonBar, STButton },
        setup: () => ({ args }),
        template: `<STButtonBar v-bind="args">${threeButtons}</STButtonBar>`,
    }),
};

export const AlignedRight: Story = {
    args: { align: 'right' },
    render: args => ({
        components: { STButtonBar, STButton },
        setup: () => ({ args }),
        template: `
            <STButtonBar v-bind="args">
                <STButton variant="text" icon="label">Kortingscode toevoegen</STButton>
                <STButton variant="primary">Betalen</STButton>
            </STButtonBar>`,
    }),
};

export const Disabled: Story = {
    render: args => ({
        components: { STButtonBar, STButton },
        setup: () => ({ args }),
        template: `
            <STButtonBar v-bind="args">
                <STButton variant="primary" disabled>Betalen</STButton>
                <STButton variant="text" icon="label" disabled>Kortingscode toevoegen</STButton>
            </STButtonBar>`,
    }),
};

export const BelowList: Story = {
    render: args => ({
        components: { STButtonBar, STButton, STList, STListItem },
        setup: () => ({ args }),
        template: `
            <div>
                <STList>
                    <STListItem><h3 class="style-title-list">Kapoenen</h3></STListItem>
                    <STListItem><h3 class="style-title-list">Welpen</h3></STListItem>
                </STList>
                <STButtonBar v-bind="args">
                    <STButton variant="text" icon="add">Groep toevoegen</STButton>
                </STButtonBar>
            </div>`,
    }),
};

export const WrapsOnPhone: Story = {
    ...ThreeButtons,
    globals: { viewport: { value: 'phone', isRotated: false } },
};

/** Small buttons inside a list row, such as below a small STCard. */
export const Small: Story = {
    args: { size: 'small' },
    render: args => ({
        components: { STButtonBar, STButton },
        setup: () => ({ args }),
        template: `
            <STButtonBar v-bind="args">
                <STButton variant="primary" size="small" icon="external">Vervolledig gegevens</STButton>
                <STButton variant="outline" size="small" icon="book">Meer info</STButton>
            </STButtonBar>`,
    }),
};
