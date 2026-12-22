import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STButton from './STButton.vue';

const variants = ['primary', 'secondary', 'destructive', 'outline', 'text'] as const;

const meta = {
    title: 'Actions/STButton',
    component: STButton,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Renders the existing `.button` markup and classes of `@stamhoofd/scss`, so it looks the same as the buttons in existing views.',
                    '',
                    '| Variant | Classes |',
                    '| --- | --- |',
                    '| `primary` | `button primary` |',
                    '| `secondary` | `button secundary` |',
                    '| `destructive` | `button destructive` |',
                    '| `outline` | `button secundary overlay`, with the border, radius and shadow of an `STDropdown` |',
                    '| `text` | `button text` |',
                    '| `icon` | `button icon <name>` |',
                    '',
                    '`size="small"` adds `small` (text, icon and outline buttons). Outline buttons also have `size="large"` (40 px). `width="full"` adds `full`. While `loading`, the spinner replaces the `LoadingButton` wrapper: it is shown inside the button with the color of its text, instead of over a faded button, so the button keeps its focus and layout.',
                    '',
                    'On touch screens, `touchArea` grows the touch area of an icon button to at least 44 × 44 px without moving the icon, within the room set for each side. See the TouchArea story.',
                ].join('\n'),
            },
        },
    },
    args: {
        variant: 'primary',
        size: 'medium',
        width: 'auto',
        icon: 'add',
        disabled: false,
        loading: false,
    },
    argTypes: {
        variant: { control: 'select', options: [...variants, 'icon'] },
        size: { control: 'inline-radio', options: ['small', 'medium', 'large'] },
        width: { control: 'inline-radio', options: ['auto', 'full'] },
    },
    render: args => ({
        components: { STButton },
        setup: () => ({ args }),
        template: '<STButton v-bind="args" label="Toevoegen">Toevoegen</STButton>',
    }),
} satisfies Meta<typeof STButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Every variant, with and without an icon, enabled, disabled and loading. */
const overview = {
    components: { STButton },
    setup: () => ({ variants }),
    template: `
        <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 20px; align-items: center;">
            <template v-for="variant of variants" :key="variant">
                <div style="grid-column: 1 / -1; font-weight: 600;">{{ variant }}</div>
                <div><STButton :variant="variant">Opslaan</STButton></div>
                <div><STButton :variant="variant" icon="add">Filter</STButton></div>
                <div><STButton :variant="variant" disabled>Opslaan</STButton></div>
                <div><STButton :variant="variant" loading>Opslaan</STButton></div>
            </template>
            <div style="grid-column: 1 / -1; font-weight: 600;">icon</div>
            <div><STButton variant="icon" icon="add" label="Filter toevoegen" /></div>
            <div><STButton variant="icon" icon="trash" label="Verwijderen" /></div>
            <div><STButton variant="icon" icon="add" label="Filter toevoegen" disabled /></div>
            <div><STButton variant="icon" icon="add" label="Filter toevoegen" loading /></div>
        </div>`,
};

export const Variants: Story = {
    globals: { viewport: { value: 'desktop', isRotated: false } },
    render: () => overview,
};

export const VariantsOnPhone: Story = {
    name: 'Variants on phone',
    globals: { viewport: { value: 'phone', isRotated: false } },
    render: () => overview,
};

/** Text, icon and outline buttons have a small size. Outline buttons also have a large size, to match the filter pills next to them. */
export const Sizes: Story = {
    render: () => ({
        components: { STButton },
        template: `
            <div style="display: flex; gap: 30px; align-items: center; flex-wrap: wrap;">
                <STButton variant="text" icon="add">Medium</STButton>
                <STButton variant="text" size="small" icon="add">Small</STButton>
                <STButton variant="icon" icon="add" label="Medium" />
                <STButton variant="icon" size="small" icon="add" label="Small" />
            </div>
            <div style="display: flex; gap: 30px; align-items: center; flex-wrap: wrap; margin-top: 30px;">
                <STButton variant="outline" size="small" icon="plus">Small</STButton>
                <STButton variant="outline" icon="plus">Medium</STButton>
                <STButton variant="outline" size="large" icon="plus">Large</STButton>
            </div>`,
    }),
};

export const FullWidth: Story = {
    render: () => ({
        components: { STButton },
        template: `
            <div style="display: flex; flex-direction: column; gap: 15px; max-width: 270px;">
                <STButton variant="primary" width="full">Toepassen</STButton>
                <STButton variant="secondary" width="full">Annuleren</STButton>
                <STButton variant="destructive" width="full">Verwijderen</STButton>
            </div>`,
    }),
};

export const TrailingContent: Story = {
    render: () => ({
        components: { STButton },
        template: '<STButton variant="primary">Verder<template #trailing><span class="bubble">3</span></template></STButton>',
    }),
};

export const Link: Story = {
    render: () => ({
        components: { STButton },
        template: `
            <div style="display: flex; gap: 20px; align-items: center; flex-wrap: wrap;">
                <STButton variant="primary" href="https://www.stamhoofd.be" target="_blank">Website</STButton>
                <STButton variant="text" icon="external" href="https://www.stamhoofd.be" target="_blank">Documentatie</STButton>
                <STButton variant="text" href="https://www.stamhoofd.be" disabled>Uitgeschakeld</STButton>
            </div>`,
    }),
};

/**
 * The button is disabled until `availableAt`, with an outline that fills up. Buttons with the same time become
 * available together. A wait below 100 ms shows no outline.
 */
export const AvailableAt: Story = {
    name: 'Available at a time',
    render: () => ({
        components: { STButton },
        setup: () => {
            const availableAt = ref(Date.now() + 2000);
            return { availableAt, restart: () => availableAt.value = Date.now() + 2000 };
        },
        template: `
            <div style="display: flex; flex-direction: column; gap: 20px; align-items: flex-start; max-width: 320px;">
                <STButton variant="text" icon="retry" @click="restart">Opnieuw</STButton>
                <div style="display: flex; gap: 15px; align-items: center; flex-wrap: wrap;">
                    <STButton variant="destructive" :available-at="availableAt">Verwijderen</STButton>
                    <STButton variant="primary" :available-at="availableAt">Bevestigen</STButton>
                    <STButton variant="secondary" :available-at="availableAt">Doorgaan</STButton>
                </div>
                <STButton variant="destructive" width="full" icon="trash" :available-at="availableAt + 2000">Definitief verwijderen</STButton>
            </div>`,
    }),
};

export const LongText: Story = {
    render: () => ({
        components: { STButton },
        template: `
            <div style="display: flex; flex-direction: column; gap: 15px; max-width: 200px;">
                <STButton variant="primary" icon="add">Een heel lange tekst die niet past</STButton>
                <STButton variant="text" icon="add">Een heel lange tekst die niet past</STButton>
            </div>`,
    }),
};

/** The buttons of the filter components: add a filter or condition, clear, and apply. */
export const Filters: Story = {
    render: () => ({
        components: { STButton },
        template: `
            <div style="display: flex; flex-direction: column; gap: 20px; max-width: 320px;">
                <div style="display: flex; gap: 15px; align-items: center; justify-content: space-between;">
                    <STButton variant="icon" icon="plus" label="Filter toevoegen" />
                    <STButton variant="text">Wissen</STButton>
                </div>
                <div style="display: flex; gap: 15px; align-items: center; flex-wrap: wrap;">
                    <STButton variant="outline" icon="plus">Filter</STButton>
                    <STButton variant="outline" icon="plus">Voorwaarde</STButton>
                </div>
                <STButton variant="primary" width="full">Toepassen</STButton>
            </div>`,
    }),
};

/**
 * `touchArea` grows the touch area of an icon button to at least 44 × 44 px on touch screens (`pointer: coarse`), without
 * moving the icon or changing the layout. Each side grows evenly, up to the room set for that side; the opposite side
 * grows the rest. Here the back arrow of an `STMenu` header may not reach above the header, where a bottom sheet has its
 * handle (the gray bar). On Android, the hit animation stays centered on the arrow. Turn on touch emulation in the
 * developer tools to try it.
 */
export const TouchArea: Story = {
    render: () => ({
        components: { STButton },
        template: `
            <div style="max-width: 320px; border-top: 6px solid #e0e0e0;">
                <div style="display: flex; align-items: center; gap: 4px; height: 40px; padding: 0 15px 0 10px; box-sizing: border-box; border-bottom: 1px solid #eee;">
                    <STButton variant="icon" icon="arrow-back" size="small" label="Terug" :touch-area="{ top: 9, left: 10 }" />
                    <span style="font-size: 14px; font-weight: 600;">Leeftijdsgroep</span>
                </div>
            </div>`,
    }),
};
