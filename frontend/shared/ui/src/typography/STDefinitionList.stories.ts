import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { withNavigation } from '../../tests/withNavigation.ts';
import STButton from '../actions/STButton.vue';
import STSkeleton from '../feedback/STSkeleton.vue';
import STDropdown from '../inputs/STDropdown.vue';
import STListItemTitle from '../layout/STListItemTitle.vue';
import STCopyable from './STCopyable.vue';
import STDefinitionList from './STDefinitionList.vue';
import STDefinitionListColumns from './STDefinitionListColumns.vue';
import STDefinitionListItem from './STDefinitionListItem.vue';
import STIcon from './STIcon.vue';
import STPrice from './STPrice.vue';
import STSecondaryText from './STSecondaryText.vue';

const components = { STDefinitionList, STDefinitionListColumns, STDefinitionListItem, STCopyable, STPrice, STSkeleton };

const meta = {
    title: 'Typography/STDefinitionList',
    component: STDefinitionList,
    subcomponents: { STDefinitionListItem, STDefinitionListColumns },
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'De eigenschappen van één item, zoals een lid, betaling, bestelling of verzonden e-mail. De labels staan links van de waarden. In een lijst smaller dan 400 px verdwijnen de iconen, en staan de labels erboven als niet alle waarden ernaast passen. Vervangt `<dl class="details-grid">`, `style-definition-label` met `style-definition-text`, en rijen met een icoon zonder label.',
                    '',
                    '```vue',
                    '<STDefinitionList :aria-label="$t(\'Overzicht\')">',
                    '    <STDefinitionListItem icon="flag" :label="$t(\'Status\')" :value="status" selectable arrow="down" @click="changeStatus" />',
                    '    <STDefinitionListItem icon="smartphone" :label="$t(\'GSM-nummer\')" :value="phone" copyable />',
                    '</STDefinitionList>',
                    '',
                    '<STTitle :level="2" :title="$t(\'Vragen\')" />',
                    '<STDefinitionList layout="stacked">',
                    '    <STDefinitionListItem v-for="answer of answers" :key="answer.id" :label="answer.question" :value="answer.text" :placeholder="$t(\'Niet ingevuld\')" />',
                    '</STDefinitionList>',
                    '```',
                    '',
                    '**Opbouw van een view**',
                    '',
                    '- De eerste lijst staat meteen onder de titel van de view, zonder eigen titel, met hoogstens een zestal rijen. Geef ze een `aria-label`. Enkel hier staan iconen: alle rijen hebben er een, of geen enkele. Het label blijft altijd staan.',
                    '- Een volgend onderwerp krijgt een titel van niveau 2 en een eigen lijst. Kleinere titels daaronder gebruiken we niet.',
                    '- Volgorde: bedragen en datums, personen en contact, antwoorden op vragen, technische gegevens.',
                    '- Gerelateerde items, zoals de betalingen op een factuur, zijn rijen in een `STList`. Zijn het er meestal maar één of twee, zoals de betalingen van een bestelling, dan mogen het rijen in de eerste lijst zijn. Totalen blijven een prijsoverzicht.',
                    '',
                    '**Waarden**',
                    '',
                    '- Een rij zonder waarde wordt niet getoond. Gebruik `placeholder` als het belangrijk is dat de waarde ontbreekt.',
                    '- `copyable` is voor wat mensen elders plakken: een rekeningnummer, mededeling, e-mailadres, gsm-nummer of adres. Niet voor datums en bedragen.',
                    '- Een rij opent iets (`selectable` of `href`), of heeft kleine knoppen in `actions`. Niet allebei.',
                    '- `variant` toont een probleem bij de waarde waar het over gaat, met een icoon helemaal rechts. De tekst zelf krijgt geen kleur. Gaat het over het hele item, gebruik dan een `STMessageBox`.',
                    '- Meer uitleg over een waarde is een `STButton` met `size="tiny"` en het icoon `info-circle` in `suffix`, meteen achter de waarde.',
                    '- `layout="stacked"` is voor vragen die verenigingen zelf schrijven en lange antwoorden. `size="small"` is voor enkele waarden onder de titel van een rij in een `STList`, of voor de details van een waarde in `footer`.',
                    '- `right` is voor een bedrag per rij, zoals bij meerdere betalingen.',
                    '- `truncate-description` kapt een lang e-mailadres af, als de rij het bij het openen volledig toont.',
                    '- `size="large"` is voor wat mensen in één oogopslag lezen, zoals een ticket. Gebruik er geen iconen.',
                    '- `STDefinitionListColumns` zet korte waarden die samenhoren naast elkaar, zoals de rij en zetel van een ticket.',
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

/** De eerste lijst van een view, meteen onder de titel. */
export const Iconen: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList aria-label="Overzicht">
                <STDefinitionListItem icon="calendar" label="Wanneer" value="Zaterdag 14 maart 2026, 14:00 - 17:00" />
                <STDefinitionListItem icon="location" label="Waar" value="Lokaal De Kring" description="Schoolstraat 4, 9000 Gent" href="https://www.google.com/maps" arrow="external" />
                <STDefinitionListItem icon="group" label="Voor wie" value="Kapoenen en wouters" description="6 tot 10 jaar" />
                <STDefinitionListItem icon="edit" label="Inschrijven" value="Kan tot 10 maart 2026" selectable />
            </STDefinitionList>`,
    }),
};

/** Dezelfde lijst in een kolom die smaller is dan 400 px: alle waarden passen naast hun label. */
export const Smal: Story = {
    ...Iconen,
    decorators: [() => ({ template: '<div style="max-width: 340px"><story /></div>' })],
};

/** Eén waarde past niet naast haar label, dus staan alle labels erboven. */
export const SmalMetLangeWaarde: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList style="max-width: 340px">
                <STDefinitionListItem icon="user" label="Naam" value="Lotte Peeters" />
                <STDefinitionListItem icon="email" label="E-mailadres" value="lotte.peeters.penningmeester@demovereniging.be" copyable />
            </STDefinitionList>`,
    }),
};

/** Voor vragen die verenigingen zelf schrijven en lange antwoorden. */
export const Gestapeld: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList layout="stacked">
                <STDefinitionListItem label="Zijn er zaken waar we tijdens het kamp rekening mee moeten houden?" value="Allergisch voor noten. De EpiPen zit altijd in de rugzak.\nBel bij twijfel meteen naar de ouders." />
                <STDefinitionListItem label="Mag je kind zwemmen?" value="Ja" description="Onder begeleiding" />
                <STDefinitionListItem label="Heeft je kind een dieet?" placeholder="Niet ingevuld" />
            </STDefinitionList>`,
    }),
};

/** Eén lange notitie tussen korte waarden. */
export const EenGestapeldeRij: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Naam" value="Lotte Peeters" />
                <STDefinitionListItem label="Geboortedatum" value="12 maart 2014" />
                <STDefinitionListItem layout="stacked" label="Notities" value="Lotte is allergisch voor noten en heeft altijd een EpiPen bij in haar rugzak. Bel bij twijfel meteen naar haar ouders." />
            </STDefinitionList>`,
    }),
};

export const Kopieerbaar: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Rekeningnummer" value="BE68 5390 0754 7034" description="Op naam van Lotte Peeters" copyable />
                <STDefinitionListItem label="E-mailadres" :value="['lotte@demovereniging.be', 'lotte.peeters@demovereniging.be']" copyable />
                <STDefinitionListItem label="Adres" value="Kerkstraat 12\n9000 Gent" copyable />
                <STDefinitionListItem label="Mededeling" placeholder="Geen" copyable />
            </STDefinitionList>`,
    }),
};

/** Een rij die iets opent, een status die je wijzigt in een menu en een link naar een andere website. */
export const Aanklikbaar: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Factuur" value="2026-0142" selectable />
                <STDefinitionListItem label="Status" value="In verwerking" selectable arrow="down" />
                <STDefinitionListItem label="Website" value="www.demovereniging.be" href="https://www.stamhoofd.be" arrow="external" />
            </STDefinitionList>`,
    }),
};

export const Knoppen: Story = {
    render: () => ({
        components: { ...components, STButton },
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="E-mailadres" value="lotte@demovereniging.be" copyable>
                    <template #actions><STButton variant="icon" size="small" icon="trash" label="Verwijderen" /></template>
                </STDefinitionListItem>
                <STDefinitionListItem label="GSM-nummer" value="0470 12 34 56" copyable>
                    <template #actions><STButton variant="icon" size="small" icon="trash" label="Verwijderen" /></template>
                </STDefinitionListItem>
            </STDefinitionList>`,
    }),
};

/** De status met een rustige knop om ze te wijzigen. Zie Actions/Actions of a view. */
export const StatusMetKnop: Story = {
    render: () => ({
        components: { ...components, STButton },
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Status" value="Klad" description="Nog niet zichtbaar voor leden.">
                    <template #actions><STButton variant="outline" size="small">Publiceren</STButton></template>
                </STDefinitionListItem>
            </STDefinitionList>`,
    }),
};

export const Problemen: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="E-mailadres" value="lotte@demovereniging.be" variant="error" description="E-mails kwamen niet aan: deze mailbox bestaat niet." />
                <STDefinitionListItem label="Tweestapsverificatie" value="Uitgeschakeld" variant="warning" description="Beheerders moeten tweestapsverificatie inschakelen." />
            </STDefinitionList>`,
    }),
};

/** Een bedrag per rij staat rechts, voor het pijltje. */
export const BedragRechts: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Betaling 1" value="Bancontact" selectable>
                    <template #right><STPrice label="€ 50" /></template>
                </STDefinitionListItem>
                <STDefinitionListItem label="Betaling 2" value="Overschrijving" selectable>
                    <template #right><STPrice label="€ 31" /></template>
                </STDefinitionListItem>
            </STDefinitionList>`,
    }),
};

/** Een lang e-mailadres dat de rij bij het openen volledig toont, wordt afgekapt: de labels blijven naast de waarden. */
export const AfgekapteBeschrijving: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList style="max-width: 340px">
                <STDefinitionListItem label="Besteller" value="Lotte Peeters" description="lotte.peeters.penningmeester@demovereniging.be" truncate-description selectable />
                <STDefinitionListItem label="Geplaatst op" value="14 november 2026" />
            </STDefinitionList>`,
    }),
};

/** De details van een waarde staan eronder in een kleine lijst, in dezelfde kleur. In een smalle lijst is de waarde erboven groter. */
export const DetailsVanEenWaarde: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Datum" value="13 oktober 2026" />
                <STDefinitionListItem label="Klant" value="Demobedrijf bv">
                    <template #footer>
                        <STDefinitionList size="small">
                            <STDefinitionListItem label="Btw-nummer" value="BE0123.456.749" copyable />
                            <STDefinitionListItem label="Adres" value="Molenstraat 48, 9000 Gent" copyable />
                        </STDefinitionList>
                    </template>
                </STDefinitionListItem>
            </STDefinitionList>`,
    }),
};

/** Een kleine knop met meer uitleg staat meteen achter de waarde. */
export const MeerUitleg: Story = {
    render: () => ({
        components: { ...components, STButton },
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Transactiekosten" value="€ 0,39" description="Incl. 21% BTW">
                    <template #suffix><STButton variant="icon" size="tiny" icon="info-circle" label="Meer info" href="https://www.stamhoofd.be" target="_blank" /></template>
                </STDefinitionListItem>
            </STDefinitionList>`,
    }),
};

/** Meerdere waarden onder één label, elk met een toelichting. */
export const MeerdereWaarden: Story = {
    render: () => ({
        components: { ...components, STIcon },
        setup: () => ({
            allergies: [{ value: 'Noten', description: 'De EpiPen zit altijd in de rugzak.' }, { value: 'Gluten' }],
        }),
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Allergieën" :value="allergies" />
                <STDefinitionListItem label="Dieet" placeholder="Geen" />
                <STDefinitionListItem label="Tweestapsverificatie" value="Ingeschakeld">
                    <template #suffix><STIcon name="success" size="small" variant="success" /></template>
                </STDefinitionListItem>
            </STDefinitionList>`,
    }),
};

export const LangeInhoud: Story = {
    render: () => ({
        components,
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Naam van de contactpersoon in geval van nood" value="Lotte Peeters" />
                <STDefinitionListItem label="E-mailadres" value="lotte.peeters.penningmeester@scoutsengidsen-sint-martinus-demovereniging.be" copyable />
            </STDefinitionList>`,
    }),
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

/** Voor enkele korte waarden onder de titel van een rij in een STList. Een keuzelijst staat gecentreerd naast haar naam. */
export const Klein: Story = {
    decorators: [withNavigation],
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

/** Korte waarden die samenhoren, zoals de plaats in een zaal, staan naast elkaar. */
export const Kolommen: Story = {
    render: () => ({
        components,
        setup: () => ({ seat: [{ label: 'Zone', value: 'Parterre' }, { label: 'Rij', value: 'C' }, { label: 'Zetel', value: '6' }] }),
        template: `
            <STDefinitionList>
                <STDefinitionListItem label="Wanneer" value="Zaterdag 20 maart 2027, 20:00 - 22:30" />
                <STDefinitionListColumns :items="seat" />
                <STDefinitionListItem label="Tarief" value="Standaard" />
            </STDefinitionList>`,
    }),
};

/** Voor wat mensen in één oogopslag lezen, zoals een ticket. */
export const Groot: Story = {
    render: () => ({
        components: { ...components, STButton, STIcon },
        setup: () => ({ seat: [{ label: 'Zone', value: 'Parterre' }, { label: 'Rij', value: 'C' }, { label: 'Zetel', value: '6' }] }),
        template: `
            <STDefinitionList size="large" style="max-width: 340px">
                <STDefinitionListItem label="Locatie" value="Zaal De Lantaarn" description="Marktplein 3, 9000 Gent" />
                <STDefinitionListColumns :items="seat">
                    <template #footer>
                        <STButton variant="text">Toon op zaalplan<template #suffix><STIcon name="arrow-right-small" /></template></STButton>
                    </template>
                </STDefinitionListColumns>
                <STDefinitionListItem label="Wanneer" value="Zaterdag 20 maart 2027, 20:00 - 22:30" />
                <STDefinitionListItem label="Prijs" value="€ 12" />
            </STDefinitionList>`,
    }),
};
