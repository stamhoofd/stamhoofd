import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { menuSurface } from '../../tests/menuExamples.ts';
import { kapoenen, weekendCover } from '../../tests/sampleImages.ts';
import STThumbnail from '../typography/STThumbnail.vue';
import STMenu from './STMenu.vue';
import STMenuItem from './STMenuItem.vue';

const meta = {
    title: 'Overlays/STMenuItem',
    component: STMenuItem,
    tags: ['autodocs'],
    decorators: [
        () => ({ components: { STMenu }, template: '<STMenu label="Voorbeeld"><story /></STMenu>' }),
        menuSurface,
    ],
    parameters: {
        layout: 'fullscreen',
        docs: {
            description: {
                component: [
                    'Een rij van 32 px (44 px op een touchscreen) in een [STMenu](/docs/overlays-stmenu--docs). Links een icoon, checkbox, waarde-icoon of afbeelding; in het midden de tekst; rechts een aantal, vinkje of pijl.',
                    '',
                    '- `icon`: het grijze icoon van bv. een filter. Een waarde met een eigen icoon of afbeelding gaat in `#left` (een [STThumbnail](/docs/typography-stthumbnail--docs) of een gekleurde [STIcon](/docs/typography-sticon--docs)).',
                    '- `check="checkbox"`: meerdere keuzes. `check="checkmark"`: één keuze, met een vinkje rechts.',
                    '- `description`: een kleinere grijze regel onder de tekst, bv. de datum van een activiteit. Lange tekst loopt door op de volgende regel, net als de tekst erboven.',
                    '- `#right`: een grote [STThumbnail](/docs/typography-stthumbnail--docs) (`size="large"`) rechts, na het aantal, voor een afbeelding die links te klein is om te lezen, zoals de omslagfoto van een activiteit.',
                    '- `highlight` markeert de zoekopdracht in de tekst. `highlightRange` markeert precies één deel, bv. waar een zoekopdracht met eigen regels de tekst vond.',
                    '- De grijze selectie volgt de muis en het toetsenbord; STMenu beheert ze.',
                ].join('\n'),
            },
        },
    },
    args: { label: 'Leeftijdsgroep' },
} satisfies Meta<typeof STMenuItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithIconAndArrow: Story = {
    args: { icon: 'group', arrow: true },
};

export const Checkbox: Story = {
    render: args => ({
        components: { STMenuItem, STThumbnail },
        setup: () => ({ args, kapoenen }),
        template: `
            <STMenuItem v-bind="args">
                <template #left>
                    <STThumbnail :src="kapoenen" />
                </template>
            </STMenuItem>`,
    }),
    args: { label: 'Kapoenen', check: 'checkbox', checked: true, count: 24 },
};

export const Checkmark: Story = {
    args: { label: 'Groter dan of gelijk aan', check: 'checkmark', checked: true },
};

export const Highlight: Story = {
    args: { label: 'Standaard leeftijdsgroep', icon: 'group', highlight: 'leef', arrow: true },
};

export const HighlightRange: Story = {
    args: { label: 'E-mailadres lid', icon: 'email', highlightRange: { start: 0, end: 6 }, arrow: true },
};

export const Disabled: Story = {
    args: { label: 'Wachtlijst', icon: 'hourglass', arrow: true, disabled: true },
};

export const LongLabel: Story = {
    args: { label: 'Heeft een inschrijving waarvoor het werkjaar het huidige werkjaar is', icon: 'links', count: 1280, arrow: true },
};

export const WithDescription: Story = {
    args: { label: 'Weekend', description: 'vr 14 – zo 16 maart 2025', check: 'checkbox', checked: true },
};

export const DescriptionWithImageAndCount: Story = {
    render: args => ({
        components: { STMenuItem, STThumbnail },
        setup: () => ({ args, kapoenen }),
        template: `
            <STMenuItem v-bind="args">
                <template #left>
                    <STThumbnail :src="kapoenen" />
                </template>
            </STMenuItem>`,
    }),
    args: { label: 'Kapoenen', description: '6 tot 8 jaar', check: 'checkbox', checked: false, count: 24 },
};

export const LargeImageOnTheRight: Story = {
    name: 'Large image on the right',
    render: args => ({
        components: { STMenuItem, STThumbnail },
        setup: () => ({ args, weekendCover }),
        template: `
            <STMenuItem v-bind="args">
                <template #right>
                    <STThumbnail :src="weekendCover" size="large" />
                </template>
            </STMenuItem>
            <STMenuItem label="Kamp" description="ma 21 – do 31 juli 2025" check="checkbox" :count="64" />`,
    }),
    args: { label: 'Weekend', description: 'vr 14 – zo 16 maart 2025', check: 'checkbox', checked: true, count: 24 },
};

export const LongDescription: Story = {
    args: {
        label: 'Groot kamp voor alle takken samen in de Ardennen',
        description: 'ma 21 juli – do 31 juli 2025 · Scouts en Gidsen Sint-Jan Berchmans',
        check: 'checkbox',
        count: 1280,
    },
};

export const States: Story = {
    name: 'All rows together',
    render: () => ({
        components: { STMenuItem, STThumbnail },
        setup: () => ({ kapoenen }),
        template: `
            <STMenuItem label="Leeftijdsgroep" icon="group" arrow />
            <STMenuItem label="Kapoenen" check="checkbox" checked :count="24">
                <template #left>
                    <STThumbnail :src="kapoenen" />
                </template>
            </STMenuItem>
            <STMenuItem label="Welpen" check="checkbox" :count="31" />
            <STMenuItem label="Weekend" description="vr 14 – zo 16 maart 2025" check="checkbox" checked />
            <STMenuItem label="Groter dan" check="checkmark" checked />
            <STMenuItem label="Kleiner dan" check="checkmark" />
            <STMenuItem label="Wachtlijst" icon="hourglass" arrow disabled />`,
    }),
};
