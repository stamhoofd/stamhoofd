import type { Meta, StoryObj } from '@storybook/vue3-vite';
import type { Component } from 'vue';
import STButton from '../actions/STButton.vue';
import STInput from '../inputs/STInput.vue';
import STInputBox from '../inputs/STInputBox.vue';
import STToolbar from './STToolbar.vue';

const phone = { viewport: { value: 'phone', isRotated: false } };
/** In a frame of its own in the docs, as the toolbar is placed relative to the window */
const frame = { docs: { story: { inline: false, height: '620px' } } };

/**
 * In a full view the buttons follow the content, aligned left with the primary (last) button first. In modals, sheets
 * and on phones the toolbar sticks to the bottom with the buttons on the right. The left slot is deprecated.
 */
const meta = {
    title: 'Navigation/STToolbar',
    component: STToolbar,
    tags: ['autodocs'],
} satisfies Meta<typeof STToolbar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Below the content of a view */
const belowContent = () => ({ template: '<div style="height: 100vh; display: grid;"><div class="st-view"><main><p>Inhoud van de view.</p></main><story /></div></div>' });

export const Default: Story = {
    decorators: [belowContent],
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
    decorators: [belowContent],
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

const form = '<STInputBox v-for="index of 9" :key="index" v-slot="{ id }" :label="\'Vraag \' + index"><STInput :id="id" /></STInputBox>';
const formComponents = { STInput: STInput as Component, STInputBox: STInputBox as Component };
/** Takes the place of the virtual keyboard */
const keyboard = '<div aria-hidden="true" style="position: fixed; inset: auto 0 0; height: 300px; z-index: 200; background: var(--color-gray-3);" />';

const renderStep: Story['render'] = () => ({
    components: { STButton, STToolbar },
    template: `
        <STToolbar behind-keyboard>
            <template #right>
                <STButton variant="primary">Doorgaan</STButton>
            </template>
        </STToolbar>`,
});

/** For the steps of a flow. Stays at the bottom of the screen while the content scrolls below it. */
export const BehindKeyboard: Story = {
    globals: phone,
    parameters: frame,
    decorators: [
        () => ({
            components: formComponents,
            template: `<div style="height: 100vh; display: grid;"><div class="st-view"><main>${form}<story /></main></div></div>`,
        }),
    ],
    render: renderStep,
};

/** With the virtual keyboard open (the gray area): scroll to the end to find the button. */
export const BehindOpenKeyboard: Story = {
    globals: phone,
    parameters: frame,
    decorators: [
        () => ({
            components: formComponents,
            template: `<div style="height: 100vh; display: grid; --keyboard-height: 300px;"><div class="st-view"><main>${form}<story /></main></div>${keyboard}</div>`,
        }),
    ],
    render: renderStep,
};

/** Without `behind-keyboard`, the toolbar moves up with the virtual keyboard. */
export const AboveOpenKeyboard: Story = {
    globals: phone,
    parameters: frame,
    decorators: [
        () => ({
            template: `<div style="height: 100vh; display: grid; --keyboard-height: 300px;"><div class="st-view"><main><p>Inhoud van de view.</p></main><story /></div>${keyboard}</div>`,
        }),
    ],
    render: () => ({
        components: { STButton, STToolbar },
        template: `
            <STToolbar>
                <template #right>
                    <STButton variant="destructive">Verwijderen</STButton>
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
    decorators: [belowContent],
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
