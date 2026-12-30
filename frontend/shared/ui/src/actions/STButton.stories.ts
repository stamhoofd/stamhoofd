import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { landscapePhoto } from '../../tests/sampleImages.ts';
import STIcon from '../typography/STIcon.vue';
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
                    '| `outline` | `button secundary overlay`, with the border, radius and shadow of an `STDropdown`. Without text it is a square around the icon |',
                    '| `photo` | A pill on top of a photo: yellow text on a dark, see-through background |',
                    '| `text` | `button text` |',
                    '| `icon` | `button icon <name>` |',
                    '',
                    'Primary, secondary, destructive and outline buttons are 28 px (`size="small"`), 36 px (`medium`) or 40 px (`large`, the default). Text and icon buttons only have a `small` size, and icon buttons `size="tiny"` (a 16 px icon inside a line of small text). `width="full"` adds `full`. While `loading`, the spinner replaces the `LoadingButton` wrapper: it is shown inside the button with the color of its text, instead of over a faded button, so the button keeps its focus and layout.',
                    '',
                    'On touch screens, `touchArea` grows the touch area of an icon button to at least 44 × 44 px without moving the icon, within the room set for each side. See the TouchArea story.',
                ].join('\n'),
            },
        },
    },
    args: {
        variant: 'primary',
        size: 'large',
        width: 'auto',
        icon: 'add',
        disabled: false,
        loading: false,
    },
    argTypes: {
        variant: { control: 'select', options: [...variants, 'photo', 'icon'] },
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

/** Primary, secondary, destructive and outline buttons have three sizes. Text and icon buttons have a small size. */
export const Sizes: Story = {
    render: () => ({
        components: { STButton },
        setup: () => ({ variants: ['primary', 'secondary', 'destructive', 'outline'] }),
        template: `
            <div v-for="variant of variants" :key="variant" style="display: flex; gap: 30px; align-items: center; flex-wrap: wrap; margin-bottom: 30px;">
                <STButton :variant="variant" size="small" icon="plus">Small</STButton>
                <STButton :variant="variant" size="medium" icon="plus">Medium</STButton>
                <STButton :variant="variant" size="large" icon="plus">Large</STButton>
            </div>
            <div style="display: flex; gap: 30px; align-items: center; flex-wrap: wrap;">
                <STButton variant="text" icon="add">Default</STButton>
                <STButton variant="text" size="small" icon="add">Small</STButton>
                <STButton variant="icon" icon="add" label="Default" />
                <STButton variant="icon" size="small" icon="add" label="Small" />
            </div>
            <p style="margin: 30px 0 0; font-size: 13px; line-height: 20px;">
                Tiny staat in een regel met kleine tekst <STButton variant="icon" size="tiny" icon="info-circle" label="Meer info" href="https://www.stamhoofd.be" target="_blank" />
            </p>`,
    }),
};

/** On top of a photo, such as the reset button of STImageCropper. */
export const OnPhoto: Story = {
    render: () => ({
        components: { STButton },
        setup: () => ({ landscapePhoto }),
        template: `
            <div style="display: flex; gap: 20px; align-items: center; justify-content: center; height: 200px; background-size: cover;" :style="{ backgroundImage: 'url(' + JSON.stringify(landscapePhoto) + ')' }">
                <STButton variant="photo">Herstel</STButton>
                <STButton variant="photo" disabled>Herstel</STButton>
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

/** Een `outline` knop zonder tekst is vierkant. In een grid wordt ze zo breed als haar kolom, zoals de knoppen om te spiegelen in de plattegrondbouwer. */
export const OutlineIconOnly: Story = {
    render: () => ({
        components: { STButton },
        template: `
            <div style="display: flex; gap: 20px; align-items: center; flex-wrap: wrap;">
                <STButton variant="outline" size="small" icon="mirror-horizontal" label="Horizontaal spiegelen" />
                <STButton variant="outline" size="medium" icon="mirror-horizontal" label="Horizontaal spiegelen" />
                <STButton variant="outline" size="large" icon="mirror-horizontal" label="Horizontaal spiegelen" />
                <STButton variant="outline" size="small" icon="mirror-horizontal" label="Horizontaal spiegelen" disabled />
                <STButton variant="outline" size="small" icon="mirror-horizontal" label="Horizontaal spiegelen" loading />
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; width: 90px;">
                    <STButton variant="outline" size="small" icon="mirror-horizontal" label="Horizontaal spiegelen" />
                    <STButton variant="outline" size="small" icon="mirror-vertical" label="Verticaal spiegelen" />
                </div>
            </div>`,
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

/** Een status die je met een menu wijzigt. */
export const StatusMenu: Story = {
    render: () => ({
        components: { STButton, STIcon },
        template: `
            <STButton variant="outline" size="small" icon="clock" icon-variant="success" label="Status: Verwerkt" aria-haspopup="menu">
                Verwerkt
                <template #suffix><STIcon name="arrow-down-small" size="small" /></template>
            </STButton>`,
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

/** A line of text or a title that can be clicked, with the style it already has. */
export const Plain: Story = {
    render: () => ({
        components: { STButton, STIcon },
        template: `
            <div style="display: grid; gap: 16px">
                <h2 style="margin: 0">
                    <STButton variant="plain">Tickets<template #suffix><STIcon name="arrow-right-small" size="small" /></template></STButton>
                </h2>
                <STButton variant="plain">105 × Volwassene · € 1.260<template #suffix><STIcon name="arrow-right-small" size="small" /></template></STButton>
                <STButton variant="plain" disabled>33 × Kind · € 231</STButton>
            </div>`,
    }),
};
