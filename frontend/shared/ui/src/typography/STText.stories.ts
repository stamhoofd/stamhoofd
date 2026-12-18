import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STTitle from './STTitle.vue';
import STText from './STText.vue';

const meta = {
    title: 'Typography/STText',
    component: STText,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STText voor een alinea uitleg in een view of dialoog, zoals de inleiding onder de titel. Gebruik voor de regels in een lijst- of tabelrij [STSecondaryText](/docs/typography-stsecondarytext--docs) en voor een melding die moet opvallen [STMessageBox](/docs/feedback-stmessagebox--docs).',
                    '',
                    '### Migratie van `style-description`',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<p class="style-description-small">...</p>',
                    '<p class="style-description">...</p>',
                    '<p class="style-description-block">...</p>',
                    '<p class="style-description-large">...</p>',
                    '',
                    '<!-- Nieuw -->',
                    '<STText size="small">...</STText>',
                    '<STText>...</STText>',
                    '<STText>...</STText>',
                    '<STText size="large">...</STText>',
                    '```',
                    '',
                    'STText rendert dezelfde `<p>` met dezelfde klasse. Direct na de titel van een view krijgt de alinea de ruimte van `style-description-block`, zoals voorheen. Voor `pre-wrap` en `style-limit-lines` bestaat nog geen equivalent.',
                ].join('\n'),
            },
        },
    },
    render: args => ({
        components: { STText },
        setup: () => ({ args }),
        template: '<STText v-bind="args">Met een beveiligingssleutel wordt gevoelige data versleuteld bewaard. Alleen wie een sleutel heeft, kan die data openen.</STText>',
    }),
} satisfies Meta<typeof STText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Sizes: Story = {
    render: () => ({
        components: { STText },
        template: `
            <div style="display: grid; gap: 16px; max-width: 500px">
                <STText size="small">Small: deze sleutel kan daarna geen versleutelde data meer openen.</STText>
                <STText>Medium: deze sleutel kan daarna geen versleutelde data meer openen.</STText>
                <STText size="large">Large: deze sleutel kan daarna geen versleutelde data meer openen.</STText>
            </div>`,
    }),
};

export const AfterTitle: Story = {
    name: 'After the title of a view',
    render: () => ({
        components: { STText, STTitle },
        template: `
            <main style="max-width: 500px">
                <STTitle>Beveiligingssleutels</STTitle>
                <STText>Met een beveiligingssleutel wordt gevoelige data versleuteld bewaard. Alleen wie een sleutel heeft, kan die data openen. Dit kan een hardware key of een passkey zijn.</STText>
                <STText>Een beveiligingssleutel is geen aanmeldmethode en telt niet als tweestapsverificatie.</STText>
            </main>`,
    }),
};
