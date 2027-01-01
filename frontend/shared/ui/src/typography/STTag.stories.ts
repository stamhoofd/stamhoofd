import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STTag from './STTag.vue';

const meta = {
    title: 'Typography/STTag',
    component: STTag,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STTag voor korte, alleen-lezen metadata zoals “Ter plaatse” of een status zoals “Voltooid”. Laat variant weg voor neutrale gegevens. Benoem de status altijd in tekst, ook als het icoon kleur krijgt. Voegt het icoon iets toe aan de tekst, geef dat dan een naam met `iconLabel`. Gebruik `progress` in plaats van een icoon voor een status die nog bezig is, zoals “Bezig met verzenden”. Gebruik voor een actie zoals “Annuleren” een knop en voor een selecteerbaar filter een filterknop. Met `filled` krijgt de tag een achtergrond in de kleur van de status, voor een status waar mensen naar zoeken. Zet lange toelichtingen in gewone tekst, want een tag kapt ze af.',
                    '',
                    '### Migratie van `style-tag`',
                    '',
                    'Importeer `STTag` uit `@stamhoofd/ui/typography/STTag.vue`. Kies een herkenbaar icoon en behoud de vertaalde tekst.',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<span class="style-tag gray">Ter plaatse</span>',
                    '<span class="style-tag success">Voltooid</span>',
                    '<span class="style-tag warn">Nog te betalen</span>',
                    '',
                    '<!-- Nieuw -->',
                    '<STTag icon="location" label="Ter plaatse" />',
                    '<STTag icon="success" variant="success" label="Voltooid" />',
                    '<STTag icon="warning" variant="warning" label="Nog te betalen" />',
                    '```',
                    '',
                    'Voor dezelfde betekenis wordt `warn` → `warning` en `secundary` → `secondary`. Voor `success`, `error` en `tertiary` blijft de naam gelijk. Laat `variant` weg voor neutrale gegevens zoals `gray`. Kies `primary` alleen voor bewuste nadruk.',
                    '',
                    'Vervang alleen als de nieuwe vorm past. De oude tag heeft een gekleurde achtergrond en standaard 11 px vette tekst. STTag heeft een rand, donkere tekst van 12 px en een verplicht icoon van 14 px. De tekst en een neutraal icoon zijn altijd `$color-dark-lighter`, nooit grijs. Alleen het icoon krijgt kleur, met een variant. De hele tag is 24 px hoog en maximaal 280 px breed. Bij een schermbreedte tot en met 550 px is dat maximaal 200 px. Die breedte omvat de rand, binnenruimte, tussenruimte en het icoon. Te lange tekst eindigt met een beletselteken.',
                    '',
                    'Behoud de oude weergave waar de vulling of een speciaal ontwerp zoals `discount` of `payconiq` nodig is. Voor `small`, `large` en `tags-without-background` bestaat geen equivalent. Laat de ouder de afstand van `inline-first` regelen.',
                ].join('\n'),
            },
        },
    },
    args: { icon: 'location', label: 'Ter plaatse' },
} satisfies Meta<typeof STTag>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Neutral: Story = {};

export const IconWithMeaning: Story = {
    args: { icon: 'truck', iconLabel: 'Levering', label: 'za 13 feb, 16-18u' },
};

export const Status: Story = {
    args: { icon: 'success', variant: 'success', label: 'Voltooid' },
};

/** A background instead of a border, for a status people look for in a list. */
export const Filled: Story = {
    render: () => ({
        components: { STTag },
        template: `
            <div style="display: flex; flex-wrap: wrap; gap: 6px">
                <STTag filled icon="success" variant="success" label="Je komt" />
                <STTag filled icon="help" variant="warning" label="Je komt misschien" />
                <STTag filled icon="canceled" variant="error" label="Je komt niet" />
                <STTag filled icon="help" variant="primary" label="Kom je?" />
                <STTag filled icon="clock" variant="secondary" label="In behandeling" />
                <STTag filled icon="box" variant="tertiary" label="Af te halen" />
                <STTag filled icon="declined" label="Verontschuldigd" />
            </div>`,
    }),
};

export const Progress: Story = {
    args: { icon: undefined, progress: 0.4, label: 'Bezig met verzenden' },
};

export const Waiting: Story = {
    args: { icon: undefined, progress: 0, label: 'In wachtrij' },
};

export const LongLabel: Story = {
    args: { label: 'Afhalen aan de hoofdingang van het ontmoetingscentrum' },
};

export const Overview: Story = {
    render: () => ({
        components: { STTag },
        template: `
            <div style="display: grid; gap: 16px; justify-items: start; grid-template-columns: minmax(0, 1fr)">
                <div style="display: flex; flex-wrap: wrap; gap: 6px">
                    <STTag icon="new" variant="primary" label="Nieuw" />
                    <STTag icon="clock" variant="secondary" label="In behandeling" />
                    <STTag icon="box" variant="tertiary" label="Af te halen" />
                    <STTag icon="success" variant="success" label="Voltooid" />
                    <STTag icon="canceled" variant="error" label="Geannuleerd" />
                    <STTag icon="warning" variant="warning" label="Nog € 5,00" />
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 6px">
                    <STTag icon="date-time" label="za 14 dec, 19:30 – 20:00" />
                    <STTag icon="location" label="Ter plaatse" />
                    <STTag icon="card" label="Bancontact" />
                    <STTag icon="email" label="k.janssens@example.com" />
                    <STTag icon="smartphone" label="0472 11 22 33" />
                    <STTag icon="calendar" label="Besteld vandaag, 19:02" />
                    <STTag icon="bag" label="Afhalen" />
                    <STTag icon="truck" label="Leveren" />
                    <STTag icon="cutlery" label="Ter plaatse consumeren" />
                </div>
                <STTag icon="location" label="Afhalen aan de hoofdingang van het ontmoetingscentrum" />
            </div>`,
    }),
};
