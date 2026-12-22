import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STCopyable from './STCopyable.vue';
import STDefinition from './STDefinition.vue';
import STIcon from './STIcon.vue';
import STSecondaryText from './STSecondaryText.vue';

const components = { STList, STListItem, STDefinition, STCopyable, STIcon, STSecondaryText };

const meta = {
    title: 'Typography/STDefinition',
    component: STDefinition,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een waarde met haar naam erboven, zoals in de gegevens van een bestelling of betaling. Vervangt `<h3 class="style-definition-label">` met `<p class="style-definition-text">`, meestal in een `STListItem`.',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<STListItem>',
                    '    <h3 class="style-definition-label">{{ $t(\'Naam\') }}</h3>',
                    '    <p class="style-definition-text">{{ name }}</p>',
                    '</STListItem>',
                    '',
                    '<!-- Nieuw -->',
                    '<STListItem>',
                    '    <STDefinition :label="$t(\'Naam\')" :value="name" />',
                    '</STListItem>',
                    '```',
                    '',
                    '| Oud | Nieuw |',
                    '| --- | --- |',
                    '| `style-definition-text pre-wrap` | `value`: regeleindes blijven altijd behouden |',
                    '| `style-definition-text placeholder` | `placeholder`, getoond als er geen waarde is |',
                    '| `style-definition-text with-icons` | de iconen in de slot `suffix` |',
                    '| `v-copyable` met `style-copyable` | een `STCopyable` in de standaardslot |',
                    '| `<p class="style-description-small">` eronder | een `STSecondaryText` na de STDefinition |',
                    '',
                    'Attributen zoals `data-testid` komen op de waarde terecht. Gebruik `STDefinitionList` voor een compacte lijst met de namen links en de waarden rechts.',
                ].join('\n'),
            },
        },
    },
    args: { label: 'Naam', value: 'Lotte Peeters' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: '<STList><STListItem><STDefinition v-bind="args" /></STListItem></STList>',
    }),
} satisfies Meta<typeof STDefinition>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Standaard: Story = {};

export const MeerdereRegels: Story = {
    args: { label: 'Opmerkingen', value: 'Graag leveren na 18 uur.\nBel aan bij de buren als er niemand thuis is.' },
};

export const ZonderWaarde: Story = {
    args: { label: 'Tags', value: '', placeholder: 'Geen' },
};

export const LangeWaarde: Story = {
    args: { label: 'E-mailadres', value: 'lotte.peeters.penningmeester@scoutsengidsen-sint-martinus-voorbeeld.example' },
    globals: { viewport: { value: 'phone', isRotated: false } },
};

export const MetIconen: Story = {
    render: () => ({
        components,
        template: `
            <STList>
                <STListItem>
                    <STDefinition label="Betaalmethode" value="Overschrijving">
                        <template #suffix>
                            <STIcon name="success" size="medium" variant="primary" label="Betaald" />
                        </template>
                    </STDefinition>
                </STListItem>
            </STList>`,
    }),
};

export const Kopieerbaar: Story = {
    render: () => ({
        components,
        template: `
            <STList>
                <STListItem>
                    <STDefinition label="Mededeling">
                        <STCopyable>+++123/4567/89012+++</STCopyable>
                    </STDefinition>
                </STListItem>
            </STList>`,
    }),
};

export const Bestelling: Story = {
    render: () => ({
        components,
        template: `
            <STList>
                <STListItem>
                    <STDefinition label="Bestelnummer" value="1042" />
                </STListItem>
                <STListItem>
                    <STDefinition label="Naam">
                        <STCopyable>Lotte Peeters</STCopyable>
                    </STDefinition>
                </STListItem>
                <STListItem>
                    <STDefinition label="Betaalmethode" value="Overschrijving">
                        <template #suffix>
                            <STIcon name="clock" size="medium" label="Nog niet betaald" />
                        </template>
                    </STDefinition>
                </STListItem>
                <STListItem>
                    <STDefinition label="Afhaaldatum" value="Zaterdag 14 december 2024" />
                    <STSecondaryText label="Tussen 19:30 en 20:00" />
                </STListItem>
                <STListItem>
                    <STDefinition label="Opmerkingen" value="Graag leveren na 18 uur.\nBel aan bij de buren als er niemand thuis is." />
                </STListItem>
                <STListItem>
                    <STDefinition label="Tags" placeholder="Geen" />
                </STListItem>
            </STList>`,
    }),
};
