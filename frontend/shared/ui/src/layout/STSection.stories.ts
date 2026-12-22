import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STButton from '../actions/STButton.vue';
import STMessageBox from '../feedback/STMessageBox.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STSection from './STSection.vue';
import STTableRowTitle from './STTableRowTitle.vue';
import STView from './STView.vue';

const components = { STView, STSection, STMessageBox, STList, STListItem, STTableRowTitle, STSecondaryText, STThumbnail, STButton };

const rowTemplate = (items: string) => `
    <STList>
        <STListItem v-for="item of ${items}" :key="item.title" class="left-center">
            <template #left><STThumbnail :icon="item.icon" size="large" /></template>
            <STTableRowTitle :title="item.title" />
            <STSecondaryText :label="item.details" />
        </STListItem>
    </STList>`;

const keys = [
    { icon: 'key', title: 'Hardware key secretariaat', details: 'Toegevoegd op 3 december 2026' },
    { icon: 'key', title: 'Passkey Sofie', details: 'Toegevoegd op 9 december 2026' },
];
const recovery = [{ icon: 'download', title: 'Herstelcode downloaden', details: 'Bewaar ze op papier, op een veilige plaats' }];
const history = [{ icon: 'clock', title: 'Sleutel verwijderd', details: 'Door Jan De Smet op 1 december 2026' }];
const admins = [
    { icon: 'user', title: 'Sofie Peeters', details: 'Hoofdbeheerder' },
    { icon: 'user', title: 'Jan De Smet', details: 'Financiën' },
];

const meta = {
    title: 'Layout/STSection',
    component: STSection,
    tags: ['autodocs'],
    args: {
        title: 'Herstel',
        description: 'Met een herstelcode open je de versleutelde data als je geen sleutel meer hebt.',
    },
    parameters: {
        docs: {
            description: {
                component: [
                    'Een sectie in een view: een titel, een korte uitleg en de inhoud. Opeenvolgende secties krijgen een lijn over de volledige breedte. De sectie bepaalt de afstanden, dus de inhoud gebruikt componenten zonder marge, zoals STMessageBox en STList.',
                    '',
                    'Zet inhoud die direct onder de titel van de view hoort in een sectie zonder titel.',
                    '',
                    '### Migratie',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<hr>',
                    '<h2>Herstel</h2>',
                    '<p>Met een herstelcode open je ...</p>',
                    '<STList>...</STList>',
                    '',
                    '<!-- Nieuw -->',
                    '<STSection title="Herstel" description="Met een herstelcode open je ...">',
                    '    <STList>...</STList>',
                    '</STSection>',
                    '```',
                    '',
                    'De afstanden zijn die van `h1 + h2`, `h2 + p`, `hr` en `hr + h2` in `@stamhoofd/scss`.',
                ].join('\n'),
            },
        },
    },
    decorators: [
        () => ({ template: '<div style="height: 100vh; display: grid;"><story /></div>' }),
    ],
    render: args => ({
        components,
        setup: () => ({ args, keys, recovery, history }),
        template: `
            <STView title="Beveiligingssleutels">
                <STSection>
                    <STMessageBox>Voeg minstens twee sleutels toe, zodat je de data nog kan openen als je er een verliest.</STMessageBox>
                    ${rowTemplate('keys')}
                </STSection>
                <STSection v-bind="args">
                    ${rowTemplate('recovery')}
                </STSection>
                <STSection title="Geschiedenis">
                    ${rowTemplate('history')}
                </STSection>
            </STView>`,
    }),
} satisfies Meta<typeof STSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InView: Story = {
    name: 'In een view',
};

export const TitleFirst: Story = {
    name: 'Sectietitel direct onder de titel',
    args: { title: 'Beheerders', description: 'Beheerders kunnen alle gegevens zien en aanpassen.' },
    render: args => ({
        components,
        setup: () => ({ args, admins, history }),
        template: `
            <STView title="Toegang">
                <STSection v-bind="args">
                    ${rowTemplate('admins')}
                </STSection>
                <STSection title="Geschiedenis">
                    ${rowTemplate('history')}
                </STSection>
            </STView>`,
    }),
};

export const WithActions: Story = {
    name: 'Met knoppen',
    args: { title: 'Beheerders', description: '' },
    render: args => ({
        components,
        setup: () => ({ args, admins }),
        template: `
            <STView title="Toegang">
                <STSection v-bind="args">
                    <template #actions>
                        <STButton variant="text" icon="add">Toevoegen</STButton>
                    </template>
                    ${rowTemplate('admins')}
                </STSection>
            </STView>`,
    }),
};

export const LongText: Story = {
    name: 'Lange tekst',
    args: {
        title: 'Herstelcodes voor wanneer alle beveiligingssleutels van de vereniging verloren zijn',
        description: 'Met een herstelcode open je de versleutelde data als je geen sleutel meer hebt. Bewaar de code op papier, op een veilige plaats die alleen het bestuur kent, en maak een nieuwe zodra iemand het bestuur verlaat.',
    },
};
