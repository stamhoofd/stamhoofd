import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STIcon from './STIcon.vue';

const meta = {
    title: 'Typography/STIcon',
    component: STIcon,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STIcon voor een herkenbaar symbool uit de Stamhoofd-iconenset. Laat `label` weg voor een decoratief icoon. Bij een zelfstandig icoon geeft `label` uitsluitend de toegankelijke naam via `aria-label`, bijvoorbeeld “Vergrendeld”. Er verschijnt geen zichtbare tekst. Gebruik voor een actie zoals “Sluiten” een knop met een toegankelijke naam. Maak het icoon zelf niet klikbaar.',
                    '',
                    'Plaats geen losse tekst naast STIcon en voeg zelf geen HTML toe voor de uitlijning. De omliggende component moet tekst intern in een `span` plaatsen en met het icoon uitlijnen. Gebruik [STTag](/docs/typography-sttag--docs) voor korte metadata of een status zoals “Voltooid”.',
                    '',
                    '### Kleur',
                    '',
                    'Zonder `variant` krijgt het icoon de kleur van de tekst eromheen. Geef een `variant` bij een status of een waarde met een eigen kleur, zoals de status van een bestelling naast haar naam: `primary` (info), `secondary`, `tertiary`, `success`, `error` of `warning`. Dezelfde kleuren gebruikt [STTag](/docs/typography-sttag--docs). Benoem de status altijd in tekst ernaast: kleur alleen is niet toegankelijk. Gebruik geen kleur voor decoratieve iconen, zoals het icoon van een filter of een knop.',
                    '',
                    'Op een lichte achtergrond is elke kleur automatisch een kleine stap donkerder dan dezelfde kleur op een knop, zodat het icoon goed zichtbaar blijft. Bij een lichte kleur, zoals geel of lichtblauw, is die stap groter. Geel wordt ook iets oranjer. Op een donkere achtergrond is elke kleur juist een stap lichter, het meest bij een donkere kleur zoals blauw of paars. Dat geldt ook voor de eigen hoofdkleur van een vereniging. Gebruik voor gekleurde tekst of een icoon in een andere component de mixin `color-on-background` van `@stamhoofd/scss/base/variables` in plaats van `color: $color-warning`.',
                    '',
                    'Staan de iconen van meerdere waarden naast elkaar (“Nieuw, In behandeling”), dan zet de omliggende component ze met 2 px tussenruimte op een rij. Voor afbeeldingen van waarden is er [STThumbnail](/docs/typography-stthumbnail--docs).',
                    '',
                    '### Migratie van `span.icon`',
                    '',
                    'Importeer `STIcon` uit `@stamhoofd/ui/typography/STIcon.vue`. Neem de icoonnaam over in `name`. Voor een los icoon geldt:',
                    '',
                    '| Oud | Nieuw | Formaat |',
                    '| --- | --- | --- |',
                    '| `tiny` | `small` | 16 px |',
                    '| `small` | `medium` | 20 px |',
                    '| zonder maat | `large` of zonder maat | 24 px |',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<span class="icon calendar tiny" />',
                    '<span class="icon lock small" role="img" aria-label="Vergrendeld" />',
                    '<span class="icon success" />',
                    '',
                    '<!-- Nieuw -->',
                    '<STIcon name="calendar" size="small" />',
                    '<STIcon name="lock" size="medium" label="Vergrendeld" />',
                    '<STIcon name="success" />',
                    '```',
                    '',
                    'Controleer eerst de context. Een oude knop kan het icoon zelf op 20 of 16 px zetten. In STTag is het icoon 14 px. `small` gebruikt net als `tiny` de vette variant van een icoon dat er een heeft (`clock`, `disabled`, `retry`, `reverse` en `search`). `stroke` wordt `outlined`: een rand in de achtergrondkleur, voor een icoon bovenop een afbeelding, zoals de badge van STThumbnail. Voor `text-size`, kleurklassen, rotatie en `layered` bestaat geen directe mapping. Behoud die toepassingen tot het ontwerp is afgestemd. Geef geen reeks klassen door aan `name`.',
                ].join('\n'),
            },
        },
    },
    args: { name: 'success' },
} satisfies Meta<typeof STIcon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Decorative: Story = {};

export const WithLabel: Story = {
    name: 'Accessible name',
    args: { name: 'lock', label: 'Vergrendeld' },
};

export const Small: Story = {
    args: { name: 'calendar', size: 'small' },
};

export const Medium: Story = {
    args: { name: 'calendar', size: 'medium' },
};

export const Large: Story = {
    args: { name: 'calendar', size: 'large' },
};

export const Variants: Story = {
    render: () => ({
        components: { STIcon },
        template: `
            <div style="display: grid; gap: 12px">
                <div v-for="size in ['small', 'medium']" :key="size" style="display: flex; gap: 12px; align-items: center">
                    <STIcon name="new" variant="primary" :size="size" />
                    <STIcon name="clock" variant="secondary" :size="size" />
                    <STIcon name="box" variant="tertiary" :size="size" />
                    <STIcon name="success" variant="success" :size="size" />
                    <STIcon name="canceled" variant="error" :size="size" />
                    <STIcon name="warning" variant="warning" :size="size" />
                    <STIcon name="location" :size="size" />
                </div>
            </div>`,
    }),
};

/** Every icon fills about the same part of its square, so icons next to each other look equally large. */
export const SideBySide: Story = {
    render: () => ({
        components: { STIcon },
        template: `
            <div style="display: grid; gap: 12px">
                <div v-for="size in ['small', 'medium', 'large']" :key="size" style="display: flex; gap: 12px; align-items: center">
                    <STIcon v-for="name in ['location', 'box', 'basket', 'bag', 'truck', 'cutlery', 'gift', 'date-time', 'clock', 'success']" :key="name" :name="name" :size="size" />
                </div>
            </div>`,
    }),
};

export const Outlined: Story = {
    args: { name: 'clock', size: 'small', outlined: true },
    render: args => ({
        components: { STIcon },
        setup: () => ({ args }),
        template: `
            <div style="display: inline-flex; padding: 12px; border-radius: 9px; background: var(--color-primary-light)">
                <STIcon v-bind="args" />
            </div>`,
    }),
};
