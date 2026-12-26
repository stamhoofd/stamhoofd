import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import type { STTabBarItem } from './STTabBar.vue';
import STTabBar from './STTabBar.vue';

const items: STTabBarItem[] = [
    { id: 'leden', label: 'Leden', icon: 'group' },
    { id: 'activiteiten', label: 'Activiteiten', icon: 'calendar' },
    { id: 'verkoop', label: 'Verkoop', icon: 'basket', badge: '3' },
    { id: 'instellingen', label: 'Instellingen', icon: 'settings' },
];

/**
 * The main navigation of an app at the bottom of a phone or tablet. It is fixed to the bottom of the window.
 *
 * On iOS the bar is a glass capsule that floats above the content. On Android it is the navigation bar of Material 3:
 * the icon above the label in a compact window, and next to the label in a window of 600px or wider. Switch the
 * platform and the viewport in the toolbar.
 */
const meta = {
    title: 'Navigation/STTabBar',
    component: STTabBar,
    tags: ['autodocs'],
    args: {
        items,
        selected: 'leden',
    },
    render: args => ({
        components: { STTabBar },
        setup() {
            const selected = ref(args.selected);
            return { args, selected };
        },
        template: `
            <div style="height: 100vh; overflow: auto; padding: 20px 20px 120px; box-sizing: border-box;">
                <p v-for="index in 40" :key="index">Inhoud van de view, regel {{ index }}.</p>
                <STTabBar v-bind="args" :selected="selected" @select="selected = $event" />
            </div>`,
    }),
} satisfies Meta<typeof STTabBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    globals: {
        viewport: { value: 'phone', isRotated: false },
    },
};

/** A glass capsule that floats above the content. Hold the bar and drag to move the lens to another tab. */
export const IOS: Story = {
    name: 'iOS',
    globals: {
        platform: 'iOS',
        viewport: { value: 'phone', isRotated: false },
    },
};

/** Compact window: the icon above the label, with the active indicator around the icon. */
export const AndroidCompact: Story = {
    globals: {
        platform: 'android',
        viewport: { value: 'phone', isRotated: false },
    },
};

/** A window of 600px or wider: centered items, with the label next to the icon and the active indicator around both. */
export const AndroidMedium: Story = {
    globals: {
        platform: 'android',
        viewport: { value: 'tablet', isRotated: false },
    },
};

/** Moved out of the window, e.g. while a view shows its own toolbar. */
export const Hidden: Story = {
    args: {
        hidden: true,
    },
};
