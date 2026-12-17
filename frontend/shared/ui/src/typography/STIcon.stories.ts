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
                    'Gebruik STIcon voor een herkenbaar symbool uit de Stamhoofd-iconenset. Naast tekst zoals “Voltooid” is het icoon decoratief. Geef een zelfstandig icoon een vertaald label zoals “Vergrendeld”. Gebruik voor een actie zoals “Sluiten” een knop met een toegankelijke naam. Maak het icoon zelf niet klikbaar.',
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
                    '<span class="icon calendar tiny" /> Kalender',
                    '<span class="icon lock small" role="img" aria-label="Vergrendeld" />',
                    '<span class="icon success" /> Voltooid',
                    '',
                    '<!-- Nieuw -->',
                    '<STIcon name="calendar" size="small" /> Kalender',
                    '<STIcon name="lock" size="medium" label="Vergrendeld" />',
                    '<STIcon name="success" /> Voltooid',
                    '```',
                    '',
                    'Controleer eerst de context. Een oude knop kan het icoon zelf op 20 of 16 px zetten. In STTag is het icoon 14 px. Voor `text-size`, kleurklassen, rotatie, `stroke` en `layered` bestaat geen directe mapping. Behoud die toepassingen tot het ontwerp is afgestemd. Geef geen reeks klassen door aan `name`.',
                ].join('\n'),
            },
        },
    },
    args: { name: 'success' },
} satisfies Meta<typeof STIcon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Decorative: Story = {
    render: args => ({
        components: { STIcon },
        setup: () => ({ args }),
        template: '<span><STIcon v-bind="args" /> Voltooid</span>',
    }),
};

export const WithLabel: Story = {
    args: { name: 'lock', label: 'Vergrendeld' },
};

export const Sizes: Story = {
    render: () => ({
        components: { STIcon },
        template: `
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 12px">
                <STIcon name="calendar" size="small" /> 16 px
                <STIcon name="calendar" size="medium" /> 20 px
                <STIcon name="calendar" size="large" /> 24 px
            </div>`,
    }),
};
