import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STToolbar from './STToolbar.vue';

/**
 * In a full view the buttons follow the content, aligned left with the primary (last) button first, and the left slot
 * moves to the right. In modals, sheets and on phones the toolbar sticks to the bottom with the buttons on the right.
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

export const WithLeft: Story = {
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
    decorators: [
        () => ({ template: '<div style="max-width: 360px; height: 100vh; display: grid;"><story /></div>' }),
    ],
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
