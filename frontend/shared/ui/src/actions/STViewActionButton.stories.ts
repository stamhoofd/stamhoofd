import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STViewActionButton from './STViewActionButton.vue';
import { useNavigationBarStyle } from '../navigation/navigationBarStyle.ts';
import type { ViewAction } from './viewAction.ts';
import { getViewActionPlacement } from './viewAction.ts';

const actions: ViewAction[] = [
    { type: 'save' },
    { type: 'next' },
    { type: 'next', text: 'Doorgaan naar betalen' },
    { type: 'finish', text: 'Betalen', icon: 'card' },
    { type: 'send' },
    { type: 'action', text: 'Aanrekenen', icon: 'calculator' },
    { type: 'action', text: 'Aanmaken' },
    { type: 'destructive', text: 'Terugbetalen', icon: 'undo' },
    { type: 'confirm', text: 'Verwijderen', icon: 'trash', destructive: true },
];

const meta = {
    title: 'Actions/STViewActionButton',
    component: STViewActionButton,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'The main button of a view, which submits its form. A view says what the button does with `action`, and never chooses a place or color. It can add an `icon` from a fixed list to the text: only saving in the navigation bar ignores it, as that is always a checkmark. `getViewActionPlacement` decides which bar it goes in.',
                    '',
                    '| Type | Use it for | Phones and small windows | Desktop |',
                    '| --- | --- | --- | --- |',
                    '| `save` | saving the changes of the view | checkmark in the navigation bar | toolbar |',
                    '| `next` | the next step of a flow | large button in the toolbar | toolbar |',
                    '| `finish` | completing the last step of a flow | large button in the toolbar | toolbar |',
                    '| `send` | sending a message | send icon in the navigation bar | toolbar |',
                    '| `action` | anything else, outside a flow | pill with text in the navigation bar | toolbar |',
                    '| `destructive` | a form for something that is hard to undo, like a refund | red pill in the navigation bar | toolbar |',
                    '| `confirm` | a view that only asks to confirm something, like a dialog | large button in the toolbar | toolbar |',
                    '',
                    'See **Actions/Button placement** for what sets the places apart. Use the Platform toolbar button to see iOS and Android.',
                ].join('\n'),
            },
        },
    },
    args: {
        action: { type: 'save' },
        placement: 'toolbar',
        disabled: false,
        loading: false,
    },
    argTypes: {
        placement: { control: 'inline-radio', options: ['navigation-bar', 'toolbar'] },
    },
} satisfies Meta<typeof STViewActionButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Every type, enabled, disabled and loading, in the toolbar at the bottom of a view. */
export const Toolbar: Story = {
    render: () => ({
        components: { STViewActionButton },
        setup: () => ({ actions }),
        template: `
            <div style="display: grid; grid-template-columns: repeat(3, max-content); gap: 16px 24px;">
                <template v-for="(action, index) of actions" :key="index">
                    <STViewActionButton :action="action" placement="toolbar" />
                    <STViewActionButton :action="action" placement="toolbar" disabled />
                    <STViewActionButton :action="action" placement="toolbar" loading />
                </template>
            </div>`,
    }),
};

/** The types that go in the navigation bar of a small window, enabled, disabled and loading. */
export const NavigationBar: Story = {
    render: () => ({
        components: { STViewActionButton },
        setup: () => ({ actions: actions.filter(action => getViewActionPlacement(action, true) === 'navigation-bar'), barStyle: useNavigationBarStyle() }),
        template: `
            <header :data-bar-style="barStyle"><div class="st-navigation-bar" style="padding: 0;">
                <div style="display: grid; grid-template-columns: repeat(3, max-content); gap: 16px 24px;">
                    <template v-for="(action, index) of actions" :key="index">
                        <STViewActionButton :action="action" placement="navigation-bar" />
                        <STViewActionButton :action="action" placement="navigation-bar" disabled />
                        <STViewActionButton :action="action" placement="navigation-bar" loading />
                    </template>
                </div>
            </div></header>`,
    }),
};

/** Large, for the main button at the bottom of a detail view: next to a floating toolbar, or on its own. */
export const Large: Story = {
    args: {
        action: { type: 'action', text: 'Beoordelen' },
        placement: 'navigation-bar',
        size: 'large',
    },
};

/** A confirmation with a delay stays disabled until the outline is complete. */
export const Delay: Story = {
    args: {
        action: { type: 'confirm', text: 'Verwijderen', destructive: true, delay: 5000 },
    },
};
