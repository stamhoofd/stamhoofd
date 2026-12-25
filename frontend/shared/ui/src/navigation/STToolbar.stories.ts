import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STButton from '../actions/STButton.vue';
import STToolbar from './STToolbar.vue';

/**
 * In a full view the buttons follow the content, aligned left with the primary (last) button first. In modals, sheets
 * and on phones the toolbar sticks to the bottom with the buttons on the right. The left slot is deprecated.
 */
const meta = {
    title: 'Navigation/STToolbar',
    component: STToolbar,
    tags: ['autodocs'],
    decorators: [
        () => ({ template: '<div style="height: 100vh; display: grid;"><div class="st-view"><main><p>Inhoud van de view.</p></main><story /></div></div>' }),
    ],
} satisfies Meta<typeof STToolbar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: () => ({
        components: { STToolbar },
        template: `
            <STToolbar>
                <template #right>
                    <button class="button secundary" type="button">Annuleren</button>
                    <button class="button primary" type="button">Opslaan</button>
                </template>
            </STToolbar>`,
    }),
};

/** Deprecated: new views do not put content next to the toolbar buttons. Shown here for the views that still do. */
export const DeprecatedLeft: Story = {
    render: () => ({
        components: { STToolbar },
        template: `
            <STToolbar>
                <template #left>
                    3 leden geselecteerd
                </template>
                <template #right>
                    <button class="button primary" type="button">Inschrijven</button>
                </template>
            </STToolbar>`,
    }),
};

/** The last element of the content: the button scrolls along with a form, and is at the bottom when the form is short. */
export const AfterContent: Story = {
    decorators: [
        () => ({ template: '<div style="height: 100vh; display: grid;"><div class="st-view"><main><p>Inhoud van de view.</p><story /></main></div></div>' }),
    ],
    render: () => ({
        components: { STButton, STToolbar },
        template: `
            <STToolbar after-content>
                <template #right>
                    <STButton>Doorgaan</STButton>
                </template>
            </STToolbar>`,
    }),
};

/** Buttons that do not fit on one line wrap below each other. */
export const Wrapped: Story = {
    // A narrow browser window: the view takes its width from the window, so a narrow container does not work
    globals: {
        viewport: { value: '360-640', isRotated: false },
    },
    render: () => ({
        components: { STToolbar },
        template: `
            <STToolbar>
                <template #right>
                    <button class="button secundary" type="button">Annuleren</button>
                    <button class="button secundary" type="button">Opslaan als concept</button>
                    <button class="button primary" type="button">Versturen</button>
                </template>
            </STToolbar>`,
    }),
};
