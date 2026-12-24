import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STToolbar from './STToolbar.vue';

/**
 * In a full view the buttons follow the content, aligned left with the primary (last) button first. In modals, sheets
 * and on phones the toolbar sticks to the bottom with the buttons on the right. The left slot is deprecated.
 *
 * On iOS and Android the buttons float above the content, without a bar behind them. iOS shows glass buttons at the
 * bottom left and the last button (the main action) at the bottom right. Android shows the floating toolbar of
 * Material 3, with the main action as a floating action button next to it.
 */
const meta = {
    title: 'Navigation/STToolbar',
    component: STToolbar,
    tags: ['autodocs'],
    decorators: [
        () => ({ template: '<div style="height: 100vh; display: grid;"><div class="st-view"><main><p v-for="index in 30" :key="index">Inhoud van de view, regel {{ index }}.</p></main><story /></div></div>' }),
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

const floatingTemplate = `
    <STToolbar>
        <template #right>
            <button class="button secundary" type="button"><span class="icon trash" /><span>Verwijderen</span></button>
            <button class="button primary" type="button">Opslaan</button>
        </template>
    </STToolbar>`;

/** iOS: glass buttons at the bottom left, the main action at the bottom right. The content scrolls below them. */
export const IOS: Story = {
    name: 'iOS',
    globals: {
        platform: 'iOS',
        viewport: { value: 'phone', isRotated: false },
    },
    render: () => ({
        components: { STToolbar },
        template: floatingTemplate,
    }),
};

/** Android: the floating toolbar of Material 3, with the main action as a floating action button. */
export const Android: Story = {
    globals: {
        platform: 'android',
        viewport: { value: 'phone', isRotated: false },
    },
    render: () => ({
        components: { STToolbar },
        template: floatingTemplate,
    }),
};

/** A single button floats at the bottom right on iOS and Android. Switch the platform in the toolbar. */
export const FloatingSingleButton: Story = {
    globals: {
        platform: 'iOS',
        viewport: { value: 'phone', isRotated: false },
    },
    render: () => ({
        components: { STToolbar },
        template: `
            <STToolbar>
                <template #right>
                    <button class="button primary" type="button">Opslaan</button>
                </template>
            </STToolbar>`,
    }),
};

/** A disabled main action and a destructive one. */
export const FloatingStates: Story = {
    globals: {
        platform: 'android',
        viewport: { value: 'phone', isRotated: false },
    },
    render: () => ({
        components: { STToolbar },
        template: `
            <STToolbar>
                <template #right>
                    <button class="button secundary" type="button">Annuleren</button>
                    <button class="button secundary" type="button" disabled>Concept</button>
                    <button class="button destructive" type="button">Verwijderen</button>
                </template>
            </STToolbar>`,
    }),
};
