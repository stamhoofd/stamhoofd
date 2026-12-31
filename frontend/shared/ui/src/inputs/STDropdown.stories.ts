import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { belgium, france, givers, jonggivers, kapoenen, leiding, netherlands, paymentLogo, welpen } from '../../tests/sampleImages.ts';
import { withNavigation } from '../../tests/withNavigation.ts';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import type { DropdownOption } from './DropdownOption.ts';
import STDropdown from './STDropdown.vue';
import STFilterPill from './STFilterPill.vue';
import STInputBox from './STInputBox.vue';

const meta = {
    title: 'Inputs/STDropdown',
    component: STDropdown,
    tags: ['autodocs'],
    decorators: [withNavigation],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een keuzelijst met de native `<select>` van de browser. Er zijn twee varianten: `variant` bepaalt hoe de dropdown eruitziet, `size` enkel de hoogte.',
                    '',
                    '### Standaard of pill?',
                    '',
                    '- **Standaard** (`variant="default"`): een invoerveld zoals de andere velden van een formulier, met een label erboven, of in de rechterkolom van een rij. De zichtbare `<select>` volgt de breedte van zijn container (`width="full"` vult ook een flexrij). Op een telefoon blijft de tekst 16 px, anders zoomt iOS in wanneer je erop tikt.',
                    '- **Pill** (`variant="pill"`): een keuze in de tekst van een lijstrij, bv. het tarief onder de naam van een lid. Ziet eruit als een [STFilterPill](/docs/inputs-stfilterpill--docs) (dezelfde rand, tekst en hover) en is zo breed als de gekozen optie. De zichtbare pill is gewone tekst met een pijltje; de echte `<select>` ligt er onzichtbaar bovenop, met 16 px tekst. Zo opent een telefoon zijn eigen keuzelijst en zoomt iOS niet in, terwijl de tekst klein blijft.',
                    '',
                    'Een kleinere `size` maakt van een standaard dropdown dus geen pill: hij wordt enkel lager, en blijft even breed en op een telefoon even groot.',
                    '',
                    '### Maten',
                    '',
                    '| `size` | Standaard | Pill |',
                    '| --- | --- | --- |',
                    '| `small` | 28 px, naast medium filterpills of in de rechterkolom van een rij | 24 px, zoals de kleine filterpills in een lijstrij |',
                    '| `medium` | de hoogte van de andere invoervelden | 28 px, bv. in een lijstrij op een telefoon |',
                    '| `large` | 40 px, naast grote filterpills | 40 px |',
                    '',
                    '### Opties met een beschrijving of icoon',
                    '',
                    'Geef `options` mee in plaats van `<option>`-elementen. Ze openen dan in een menu, of in een bottom sheet op een telefoon, in plaats van in de native keuzelijst. Dit werkt enkel in de standaard variant; de pill gebruikt altijd `<option>`-elementen.',
                    '',
                    'De `description` staat standaard enkel in het menu. Moet er ook iets zichtbaar blijven als het menu gesloten is, geef dan een `detail` van enkele woorden mee, bv. de leeftijden van een leeftijdsgroep. `section` groepeert de opties in het menu. Met `descriptionInDetails` staan de beschrijvingen niet in het menu: een infoknop opent dan een detailweergave met de beschrijving en een knop "Toepassen". Met een muis verschijnt die knop pas als je over de optie beweegt. Een gevolg waar de gebruiker op moet letten, hoort niet in `detail` maar in een `STMessageBox` onder het veld.',
                    '',
                    '`label` is altijd de toegankelijke naam. `variant` kies je één keer: hij kan niet wijzigen nadat de dropdown getoond is.',
                ].join('\n'),
            },
        },
    },
    args: { modelValue: 'some', disabled: false, label: 'Voor wie is deze vragenlijst optioneel?', size: 'medium', width: 'default' },
    render: args => ({
        components: { STDropdown },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: `
            <STDropdown v-bind="args" v-model="value">
                <option value="everyone">Voor iedereen</option>
                <option value="some">Voor sommige leden</option>
                <option value="nobody">Voor niemand</option>
            </STDropdown>`,
    }),
} satisfies Meta<typeof STDropdown>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Disabled: Story = {
    args: { disabled: true },
};

/** The dropdown between two filter pills of the given size. */
function betweenPills(pillSize: 'medium' | 'large'): Story['render'] {
    return args => ({
        components: { STDropdown, STFilterPill },
        setup: () => ({ args, value: ref(args.modelValue), pillSize }),
        template: `
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px;">
                <STFilterPill :size="pillSize" icon="group" name="Leeftijdsgroep" operator="is" value="Givers, Jins, Leiding" />
                <STDropdown v-bind="args" v-model="value">
                    <option value="and">en</option>
                    <option value="or">of</option>
                </STDropdown>
                <STFilterPill :size="pillSize" icon="history" name="Leeftijd" operator="≥" value="18" />
            </div>`,
    });
}

/** 28 px high, for the en/of choice between medium pills. On phones the font stays 16 px so iOS does not zoom. */
export const Small: Story = {
    args: { size: 'small', modelValue: 'and', label: 'En of of' },
    render: betweenPills('medium'),
};

/** 40 px high, for the en/of choice between large pills, such as on a phone. */
export const Large: Story = {
    args: { size: 'large', modelValue: 'and', label: 'En of of' },
    render: betweenPills('large'),
};

/** Fills the width of its container, also in a flex row. */
export const FullWidth: Story = {
    args: { width: 'full' },
    render: args => ({
        components: { STDropdown },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: `
            <div style="display: flex; gap: 8px;">
                <STDropdown v-bind="args" v-model="value">
                    <option value="everyone">Voor iedereen</option>
                    <option value="some">Voor sommige leden</option>
                    <option value="nobody">Voor niemand</option>
                </STDropdown>
            </div>`,
    }),
};

export const SmallFullWidth: Story = {
    args: { size: 'small', width: 'full' },
    render: FullWidth.render,
};

export const LargeFullWidth: Story = {
    args: { size: 'large', width: 'full' },
    render: FullWidth.render,
};

/** Options with a description and an icon open in a menu, and in a bottom sheet on phones. */
export const WithOptions: Story = {
    args: {
        size: 'small',
        modelValue: 'main',
        label: 'Standaardprofiel',
        options: [
            { value: 'main', label: 'Demovereniging', description: 'www.demovereniging.be · Geverifieerd', icon: 'success', iconVariant: 'success' },
            { value: 'webshop', label: 'Webshop', description: 'webshop.demovereniging.be · Wacht op verificatie', icon: 'clock' },
            { value: 'old', label: 'Oude website', description: 'oud.demovereniging.be · Geblokkeerd', icon: 'canceled', iconVariant: 'error' },
        ],
    },
    render: args => ({
        components: { STDropdown },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: '<div style="display: flex;"><STDropdown v-bind="args" v-model="value" /></div>',
    }),
};

/** The detail of the chosen option stays visible in the closed dropdown. The menu shows it too, with the description. */
export const WithDetail: Story = {
    args: {
        modelValue: 'middle',
        label: 'Leeftijdsgroep',
        width: 'full',
        options: [
            { value: null, label: 'Geen' },
            { value: 'youngest', label: 'Jongsten', detail: '6 tot 7 jaar', description: 'Eerste leerjaar' },
            { value: 'middle', label: 'Middengroep', detail: '8 tot 10 jaar', description: 'Tweede tot vierde leerjaar' },
            { value: 'volunteers', label: 'Vrijwilligers', detail: 'Vanaf 18 jaar', description: 'Voor wie af en toe meehelpt' },
        ],
    },
    render: args => ({
        components: { STDropdown, STInputBox },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: `
            <STInputBox v-slot="{ id }" :label="args.label">
                <STDropdown v-bind="args" :id="id" v-model="value" />
            </STInputBox>`,
    }),
};

const automatic = 'Automatische aansluiting';
const notAutomatic = 'Geen automatische aansluiting';

/** Every combination that changes the look: image, detail, description (short, long, none), a long label and the section. */
const ageGroups: DropdownOption[] = [
    { value: 'kapoenen', label: 'Kapoenen', detail: '6-7 jaar', description: 'Eerste en tweede leerjaar', image: kapoenen, section: `${automatic}: Volledig jaar` },
    { value: 'welpen', label: 'Welpen', detail: '8-10 jaar', description: 'Derde tot vijfde leerjaar', image: welpen, section: `${automatic}: Volledig jaar` },
    { value: 'jonggivers', label: 'Jonggivers', detail: '11-13 jaar', image: jonggivers, section: `${automatic}: Volledig jaar` },
    { value: 'givers', label: 'Givers, met een lange naam die niet in het veld past', detail: '14-16 jaar', image: givers, section: `${automatic}: Volledig jaar` },
    { value: 'leiding', label: 'Leiding', detail: 'Vanaf 18 jaar', description: 'Voor wie wekelijks leiding geeft', image: leiding, section: `${automatic}: Begeleiders` },
    { value: 'helpers', label: 'Helpers', description: 'Voor wie af en toe meehelpt bij activiteiten of op kamp, maar niet wekelijks aanwezig is. Sluit hen zelf aan als ze meegaan op kamp.', section: notAutomatic },
    { value: 'kennismaking', label: 'Kennismaking', detail: '6 jaar', section: notAutomatic },
    { value: null, label: 'Geen aansluiting of verzekering', description: 'Deze groep wordt niet aangesloten bij Stamhoofd', section: notAutomatic },
];

/**
 * The menu leaves out the descriptions. The info button (on hover with a mouse, or arrow right) opens the description.
 * The sections show which options have the same consequence.
 */
export const DescriptionInDetails: Story = {
    args: {
        modelValue: 'welpen',
        label: 'Aansluiting/verzekering',
        width: 'full',
        descriptionInDetails: true,
        options: ageGroups,
    },
    render: WithDetail.render,
};

/** With one kind of membership, its name adds nothing to the title of the section. */
export const DescriptionInDetailsOneKind: Story = {
    args: {
        ...DescriptionInDetails.args,
        options: ageGroups.map(option => ({ ...option, section: option.section?.split(':')[0] })),
    },
    render: WithDetail.render,
};

/** When no option has an image, the menu keeps no room for one. */
export const DescriptionInDetailsWithoutImages: Story = {
    args: {
        ...DescriptionInDetails.args,
        options: ageGroups.map(option => ({ ...option, image: undefined })),
    },
    render: WithDetail.render,
};

export const DescriptionInDetailsNoneChosen: Story = {
    args: { ...DescriptionInDetails.args, modelValue: null },
    render: WithDetail.render,
};

/** Without enough room, the label is cut off and the detail stays visible. */
export const WithDetailLongText: Story = {
    args: {
        ...WithDetail.args,
        modelValue: 'long',
        options: [{ value: 'long', label: 'Begeleiding van de jongste leden', detail: 'Vanaf 18 jaar' }],
    },
    render: WithDetail.render,
};

/** Only the icon of the chosen option, for a narrow dropdown next to another field. Its text shows in the menu. */
export const IconOnly: Story = {
    args: {
        modelValue: 'asc',
        label: 'Volgorde',
        iconOnly: true,
        options: [
            { value: 'asc', label: 'Oplopend', icon: 'priority-reverse' },
            { value: 'desc', label: 'Aflopend', icon: 'priority' },
        ],
    },
    render: WithOptions.render,
};

/** Options with an image, such as the logo of a payment provider. An option without an image shows its icon at the same place. */
export const WithImages: Story = {
    args: {
        modelValue: 'stripe',
        label: 'Betaalaccount',
        width: 'full',
        options: [
            { value: null, label: 'Geen', icon: 'card-off' },
            { value: 'stripe', label: 'Demovereniging', description: '•••• 1234 · acct_demo1', image: paymentLogo, icon: 'card' },
            { value: 'stripe-2', label: 'Kampwerking', description: '•••• 5678 · acct_demo2', image: paymentLogo, icon: 'card' },
        ],
    },
    render: WithOptions.render,
};

/** The order of a list: `priority` for descending, `priority-reverse` for ascending. */
export const WithIcons: Story = {
    args: {
        modelValue: 'DESC',
        label: 'Volgorde rijen',
        width: 'full',
        options: [
            { value: 'ASC', label: 'Laagste eerst', icon: 'priority-reverse' },
            { value: 'DESC', label: 'Hoogste eerst', icon: 'priority' },
        ],
    },
    render: WithOptions.render,
};

/** A search field above a long list. On a touch screen it only gets the focus when you tap it, so the keyboard does not cover the list. */
export const Searchable: Story = {
    args: {
        modelValue: 'BE',
        label: 'Land',
        width: 'full',
        searchable: true,
        options: [
            { value: 'BE', label: 'België', flag: belgium },
            { value: 'NL', label: 'Nederland', flag: netherlands },
            { value: 'FR', label: 'Frankrijk', flag: france },
            { value: 'OTHER', label: 'Ander land', icon: 'earth' },
        ],
    },
    render: WithOptions.render,
};

/** While the value is none of the options, such as before the first choice. */
export const WithPlaceholder: Story = {
    args: { ...WithOptions.args, modelValue: null, placeholder: 'Kies een profiel' },
    render: WithOptions.render,
};

export const WithOptionsDisabled: Story = {
    args: { ...WithOptions.args, disabled: true },
    render: WithOptions.render,
};

/** small in the right slot of a list row, the size for dropdowns next to the text of a row. */
export const InListItem: Story = {
    render: () => ({
        components: { STDropdown, STList, STListItem },
        setup: () => ({ optional: ref('everyone'), column: ref('b') }),
        template: `
            <STList>
                <STListItem data-testid="one-line">
                    <h3 class="style-title-list">Optioneel</h3>
                    <template #right>
                        <STDropdown v-model="optional" size="small" label="Voor wie?">
                            <option value="everyone">Voor iedereen</option>
                            <option value="some">Voor sommige leden</option>
                        </STDropdown>
                    </template>
                </STListItem>
                <STListItem data-testid="two-lines">
                    <h3 class="style-title-list">E-mailadres</h3>
                    <p class="style-description-small">De kolom met het e-mailadres van het lid</p>
                    <template #right>
                        <STDropdown v-model="column" size="small" label="Kolom">
                            <option value="a">Kolom A</option>
                            <option value="b">Kolom B</option>
                        </STDropdown>
                    </template>
                </STListItem>
                <STListItem>
                    <h3 class="style-title-list">Zonder keuzelijst</h3>
                </STListItem>
            </STList>`,
    }),
};

/**
 * De twee varianten naast elkaar, op dezelfde plaats in een lijstrij. Een standaard dropdown met `size="small"` blijft een invoerveld
 * over de breedte van zijn container; de pill is zo breed als de gekozen optie en heeft de tekst van een filterpill.
 */
export const DefaultVersusPill: Story = {
    render: () => ({
        components: { STDropdown, STList, STListItem },
        setup: () => ({ standard: ref('first'), pill: ref('first') }),
        template: `
            <STList>
                <STListItem>
                    <h3 class="style-title-list">Standaard, size="small"</h3>
                    <div style="padding-top: 6px">
                        <STDropdown v-model="standard" size="small" label="Tarief">
                            <option value="first">Eerste kind (€ 50)</option>
                            <option value="second">Tweede kind (€ 40)</option>
                        </STDropdown>
                    </div>
                </STListItem>
                <STListItem>
                    <h3 class="style-title-list">Pill, size="small"</h3>
                    <div style="padding-top: 6px">
                        <STDropdown v-model="pill" variant="pill" size="small" label="Tarief">
                            <option value="first">Eerste kind (€ 50)</option>
                            <option value="second">Tweede kind (€ 40)</option>
                        </STDropdown>
                    </div>
                </STListItem>
            </STList>`,
    }),
};

/** Ziet eruit als een filterpill en is zo breed als de gekozen optie. */
export const Pill: Story = {
    args: { variant: 'pill', size: 'small', modelValue: 'some', label: 'Tarief' },
};

export const PillDisabled: Story = {
    args: { variant: 'pill', size: 'small', modelValue: 'some', label: 'Tarief', disabled: true },
};

/** A long option is cut off with an ellipsis when the pill does not fit. */
export const PillLongText: Story = {
    args: { variant: 'pill', size: 'small', modelValue: 'long', label: 'Tarief' },
    render: args => ({
        components: { STDropdown },
        setup: () => ({ args, value: ref(args.modelValue) }),
        template: `
            <div style="width: 200px">
                <STDropdown v-bind="args" v-model="value">
                    <option value="long">Tarief voor het tweede en volgende kind uit hetzelfde gezin (€ 40)</option>
                    <option value="short">Eerste kind (€ 50)</option>
                </STDropdown>
            </div>`,
    }),
};

/** The pill variant below the title of a list row, like the filter pills of a questionnaire. */
export const PillInListItem: Story = {
    render: () => ({
        components: { STDropdown, STFilterPill, STList, STListItem },
        setup: () => ({ price: ref('first'), bus: ref('bus') }),
        template: `
            <STList>
                <STListItem>
                    <h3 class="style-title-list">Lid met een tarief</h3>
                    <div style="padding-top: 6px">
                        <STDropdown v-model="price" variant="pill" size="small" label="Tarief">
                            <option value="first">Eerste kind (€ 50)</option>
                            <option value="second">Tweede kind (€ 40)</option>
                        </STDropdown>
                    </div>
                </STListItem>
                <STListItem>
                    <h3 class="style-title-list">Lid met een keuzemenu</h3>
                    <div style="padding-top: 6px">
                        <STDropdown v-model="bus" variant="pill" size="small" label="Bus">
                            <option value="bus">Met de bus (€ 10)</option>
                            <option value="self">Zelf brengen</option>
                        </STDropdown>
                    </div>
                </STListItem>
                <STListItem>
                    <h3 class="style-title-list">Vragenlijst</h3>
                    <div style="padding-top: 6px">
                        <STFilterPill size="small" icon="group" name="Leeftijdsgroep" operator="is" value="Welpen" readonly />
                    </div>
                </STListItem>
            </STList>`,
    }),
};
