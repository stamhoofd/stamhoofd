import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { IllustrationListExample } from '../../tests/illustrationListExample.ts';
import { groupIllustration } from '../../tests/sampleImages.ts';
import STIllustration from './STIllustration.vue';

const meta = {
    title: 'Typography/STIllustration',
    component: STIllustration,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STIllustration voor een tekening uit `@stamhoofd/assets/images/illustrations` vóór de tekst van een rij, in een overzicht van instellingen of keuzes. De tekening is decoratief: de titel van de rij benoemt ze. Voor een foto, initialen of een icoon van een waarde is er [STThumbnail](/docs/typography-stthumbnail--docs).',
                    '',
                    'De tekening is 32 px, 35 px op een scherm tot 400 px breed en 30 px tot 350 px. Ze heeft geen ruimte rond zich: de rij bepaalt de afstand tot de tekst. Er is één formaat. Grotere illustraties, zoals bij een lege toestand, blijven op de oude markup.',
                    '',
                    '### Migratie van `illustration-list`',
                    '',
                    'Importeer `STIllustration` uit `@stamhoofd/ui/typography/STIllustration.vue` en zet ze in het `left`-slot van de rij. Importeer de tekening en geef ze door met `:src`: een pad als tekst in `src` wordt bij een component niet omgezet naar een URL. Centreer ze met `left-align="center"`. De klasse `illustration-list` blijft werken zolang andere rijen nog een `<img>` hebben. De oude marge van 5 px na de tekening valt weg: boven 600 px begint de tekst van een gemigreerde rij 5 px meer naar links.',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<STList class="illustration-list">',
                    '    <STListItem class="left-center">',
                    '        <template #left><img src="@stamhoofd/assets/images/illustrations/group.svg"></template>',
                    '    </STListItem>',
                    '</STList>',
                    '<img :src="illustration" class="style-illustration-img">',
                    '',
                    '<!-- Nieuw -->',
                    '<script setup lang="ts">',
                    "import groupIllustration from '@stamhoofd/assets/images/illustrations/group.svg';",
                    '</script>',
                    '',
                    '<STList>',
                    '    <STListItem left-align="center">',
                    '        <template #left><STIllustration :src="groupIllustration" /></template>',
                    '    </STListItem>',
                    '</STList>',
                    '<STIllustration :src="illustration" />',
                    '```',
                ].join('\n'),
            },
        },
    },
    args: { src: groupIllustration },
} satisfies Meta<typeof STIllustration>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Before the text of a row, centered with `leftAlign="center"`. */
export const InList: Story = {
    name: 'In a list',
    render: () => IllustrationListExample,
};

/** On a phone the illustration is 35 px. */
export const Phone: Story = {
    ...InList,
    name: 'Phone',
    globals: { viewport: { value: 'phone' } },
};
