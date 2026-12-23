import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STSkeleton from '../feedback/STSkeleton.vue';
import STDropdown from '../inputs/STDropdown.vue';
import STListItemTitle from '../layout/STListItemTitle.vue';
import STCopyable from './STCopyable.vue';
import STDefinitionList from './STDefinitionList.vue';
import STDefinitionListItem from './STDefinitionListItem.vue';
import STPrice from './STPrice.vue';
import STSecondaryText from './STSecondaryText.vue';

const components = { STDefinitionList, STDefinitionListItem, STCopyable, STPrice, STSkeleton };

const meta = {
    title: 'Typography/STDefinitionList',
    component: STDefinitionList,
    subcomponents: { STDefinitionListItem },
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een compacte lijst met de namen links en de waarden rechts, zoals de gegevens van een lid of een factuur. Vervangt `<dl class="details-grid">` met `dt` en `dd`.',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<dl class="details-grid">',
                    '    <template v-if="phone">',
                    '        <dt>{{ $t(\'GSM-nummer\') }}</dt>',
                    '        <dd><span v-copyable class="style-copyable">{{ phone }}</span></dd>',
                    '    </template>',
                    '</dl>',
                    '',
                    '<!-- Nieuw -->',
                    '<STDefinitionList>',
                    '    <STDefinitionListItem v-if="phone" :label="$t(\'GSM-nummer\')">',
                    '        <STCopyable>{{ phone }}</STCopyable>',
                    '    </STDefinitionListItem>',
                    '</STDefinitionList>',
                    '```',
                    '',
                    'Geef een gewone tekst door in `value`: regeleindes blijven behouden, zoals met `pre-wrap`. Gebruik de standaardslot voor een `STCopyable`, een `STPrice` of een `STSkeleton` tijdens het laden. De kolom met de namen is hoogstens 40% breed. De lijst houdt de ruimte boven en onder van `details-grid` (10 px), zodat een gemigreerde view er hetzelfde uitziet.',
                    '',
                    'De markering bij hover (`details-grid hover`), `dd.description` over de volle breedte en `dt.center` hebben geen equivalent. Gebruik `STDefinition` in een `STListItem` voor een waarde met haar naam erboven.',
                ].join('\n'),
            },
        },
    },
    render: () => ({
        components,
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Naam" value="Lotte Peeters" />
                <STDefinitionListItem label="Geboortedatum" value="12 maart 2014" />
                <STDefinitionListItem label="Adres" value="Kerkstraat 12\n9000 Gent" />
            </STDefinitionList>`,
    }),
} satisfies Meta<typeof STDefinitionList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Standaard: Story = {};

export const Kopieerbaar: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Naam"><STCopyable>Lotte Peeters</STCopyable></STDefinitionListItem>
                <STDefinitionListItem label="Geboortedatum"><STCopyable>12 maart 2014</STCopyable> (12 jaar)</STDefinitionListItem>
                <STDefinitionListItem label="GSM-nummer"><STCopyable>0470 12 34 56</STCopyable></STDefinitionListItem>
                <STDefinitionListItem label="Adres"><STCopyable>Kerkstraat 12<br>9000 Gent</STCopyable></STDefinitionListItem>
            </STDefinitionList>`,
    }),
};

export const LangeInhoud: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Naam van de contactpersoon in geval van nood" value="Lotte Peeters" />
                <STDefinitionListItem label="E-mailadres" value="lotte.peeters.penningmeester@scoutsengidsen-sint-martinus-voorbeeld.example" />
                <STDefinitionListItem label="Opmerkingen" value="Lotte is allergisch voor noten en heeft altijd een EpiPen bij in haar rugzak.\nBel bij twijfel meteen naar haar ouders." />
            </STDefinitionList>`,
    }),
    globals: { viewport: { value: 'phone', isRotated: false } },
};

export const Bedragen: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Lidgeld"><STPrice label="€ 40,00" old-label="€ 50,00" /></STDefinitionListItem>
                <STDefinitionListItem label="Reeds betaald"><STPrice label="€ 15,00" /></STDefinitionListItem>
                <STDefinitionListItem label="Terugbetaald"><STPrice label="- € 5,00" variant="negative" /></STDefinitionListItem>
                <STDefinitionListItem label="Openstaand"><STPrice label="€ 30,00" variant="primary" /></STDefinitionListItem>
            </STDefinitionList>`,
    }),
};

export const Laden: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList aria-busy="true">
                <STDefinitionListItem label="Naam"><STSkeleton style="--st-skeleton-width: 120px" /></STDefinitionListItem>
                <STDefinitionListItem label="Geboortedatum"><STSkeleton style="--st-skeleton-width: 90px" /></STDefinitionListItem>
                <STDefinitionListItem label="Openstaand"><STSkeleton /></STDefinitionListItem>
            </STDefinitionList>`,
    }),
};

export const Leeg: Story = {
    render: () => ({
        components,
        template: '<div><p class="style-description">Een lijst zonder rijen neemt geen ruimte in:</p><STDefinitionList /><p class="style-description">Einde.</p></div>',
    }),
};

/** Voor enkele korte waarden onder de titel van een rij in een STList. Een keuzelijst staat gecentreerd naast haar naam. */
export const Klein: Story = {
    render: () => ({
        components: { ...components, STDropdown, STListItemTitle, STSecondaryText },
        setup: () => ({
            value: ref('main'),
            options: [
                { value: 'main', label: 'Demovereniging', description: 'www.demovereniging.be', icon: 'success', iconVariant: 'success' },
                { value: 'webshop', label: 'Webshop', description: 'webshop.demovereniging.be', icon: 'clock' },
            ],
        }),
        template: `
            <div>
                <STListItemTitle title="Demovereniging" suffix="org_demo" bold />
                <STSecondaryText label="Vervolledig je gegevens om uitbetalingen te ontvangen." />
                <STDefinitionList size="small">
                    <STDefinitionListItem label="Rekening" value="•••• 1234 (Demobank)" />
                    <STDefinitionListItem label="Uitbetaling" value="€ 1.234,50 wordt uitbetaald rond 28 december" />
                    <STDefinitionListItem label="Profiel">
                        <STDropdown v-model="value" size="small" label="Profiel" :options="options" />
                    </STDefinitionListItem>
                </STDefinitionList>
            </div>`,
    }),
};
