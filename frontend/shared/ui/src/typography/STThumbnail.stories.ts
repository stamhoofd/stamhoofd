import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { materialIcons } from '../../tests/materialIcons.ts';
import { leiding, paymentLogo, welpen } from '../../tests/sampleImages.ts';
import STMenu from '../overlays/STMenu.vue';
import STMenuItem from '../overlays/STMenuItem.vue';
import STThumbnail from './STThumbnail.vue';
import './STThumbnail.stories.scss';

// Colors the v-color directive of @stamhoofd/components gives a group or member (hue from the id, 100% saturation, 20% lightness)
// and an organization (its own color)
const groupColor = '#006622';
const memberColor = '#662200';
const organizationColor = '#d6336c';

const meta = {
    title: 'Typography/STThumbnail',
    component: STThumbnail,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STThumbnail voor de vierkante afbeelding van een waarde of een resource, links van haar naam: de foto van een leeftijdsgroep, de omslagfoto van een activiteit of het logo van een vereniging, in een filterpill, een lijst of een rij. Zet de thumbnails van meerdere waarden in een [STThumbnailStack](/docs/typography-stthumbnailstack--docs).',
                    '',
                    'Volgorde: een afbeelding (`src`), anders de initialen (`initials`) op een gekleurd vierkant, anders een icoon (`icon`). Laadt de afbeelding niet, dan valt STThumbnail terug op de initialen of het icoon. Zonder een van de drie rendert STThumbnail niets.',
                    '',
                    'Maten (`size`):',
                    '',
                    '- `small` (14 px) in een filterpill en `medium` (20 px, standaard, zoals de groepsiconen in de zijbalk) in een lijst met waarden. Initialen tonen de eerste twee letters, zodat een groep overal dezelfde letters heeft; een icoon is grijs, zonder vierkant, zodat namen uitgelijnd blijven. Met `filled` krijgt het icoon wel een vierkant in de kleur van `variant`, zoals de pakketten na de naam van een vereniging. In een [STMenu](/docs/overlays-stmenu--docs) maakt `larger-on-touch` een `medium` thumbnail 24 px op een touchscreen, waar ook de rijen en de tekst groter zijn.',
                    '- `large` (36 px) voor de titel van een rij, zoals de vroegere `IconContainer`. Initialen tonen tot drie letters (`initials-size="small"` toont twee letters even klein als drie, zoals bij een vereniging), een icoon staat op een gekleurd vierkant en `badge` toont een icoon rechtsonder. `count` toont in plaats daarvan een [STCountBadge](/docs/typography-stcountbadge--docs) met een aantal, zoals het aantal stuks van een item, en `progress` een [STProgressRing](/docs/feedback-stprogressring--docs) met een voortgang van 0 tot 1. Een aantal gaat voor op een badge, en een badge op de voortgang. De maat volgt `--block-width`, zoals de bestaande avatars: kleiner op smalle schermen en in menu\'s.',
                    '',
                    'Voor de look van de legacy betaalmethodes en domiciliëringen: `icon-size="large"` toont het icoon op 24 px, `badges` zet meerdere iconen onder elkaar (zoals het type en de status van een betaling) en `badge-size="medium"` toont een icoon van 20 px op een cirkel (of met een rand via `badge-outlined`).',
                    '',
                    '`fit="contain"` toont een afbeelding kleiner (24 px bij `large`) met een marge in de kleur van `variant` rond, zoals het logo van een betaalmethode. `fit="full"` toont de hele afbeelding zo groot mogelijk, zoals een liggend logo, met de kleur van `variant` errond (behalve bij `white`). `variant="white"` geeft een wit vierkant met een lichte schaduw, `variant="transparent"` toont een icoon zonder vierkant. `src-dark` geeft een andere afbeelding in donkere modus, zoals een licht logo. `radius="fixed"` houdt de hoeken op 9 px, ook als het vierkant kleiner is, zoals bij de bestaande foto\'s en logo\'s. `radius="circle"` is voor personen, zoals de profielfoto of initialen van een lid.',
                    '',
                    '`color` geeft het vierkant de tint van een resource (een hexkleur). De kleur afleiden uit een groep, vereniging of lid gebeurt in `@stamhoofd/components`. `variant` kiest een vaste kleur, zoals `gray` of `error` voor een icoon. Initialen en de badge zijn decoratief: de naam en de status staan in de tekst ernaast.',
                    '',
                    'Gebruik STThumbnail niet voor een status zonder resource (gebruik [STIcon](/docs/typography-sticon--docs) met een `variant`), en geef de thumbnail zelf geen actie: zet ze in een knop met een eigen naam. `hover-icon` toont dan een icoon over de thumbnail zolang de muis erop staat, zoals een camera op een foto die je kan wijzigen, en `loading` een spinner tijdens het bewaren. Een touchscreen heeft geen hover: toon daar een `badge`.',
                    '',
                    '```vue',
                    '<STThumbnail :src="group.squarePhotoUrl" :initials="initials.letters" :color="initials.color" size="small" />',
                    '<STThumbnail icon="email" variant="error" badge="add" size="large" />',
                    '<STThumbnail icon="basket" variant="gray" :count="3" size="large" />',
                    '<STThumbnail icon="group" variant="gray" :progress="0.4" size="large" />',
                    '<STThumbnail :src="logo" fit="contain" variant="gray" icon="card" size="large" />',
                    '<STThumbnail icon="bank" icon-size="large" :badges="[{ icon: \'undo\', variant: \'primary\' }, { icon: \'hourglass\', variant: \'primary\' }]" size="large" />',
                    '<STThumbnail icon="bank" icon-size="large" variant="gray" badge="success" badge-variant="success" badge-size="medium" size="large" />',
                    '```',
                ].join('\n'),
            },
        },
    },
    args: { src: welpen },
} satisfies Meta<typeof STThumbnail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Image: Story = {};

/** A person, such as the profile picture or the initials of a member. */
export const Circle: Story = {
    render: () => ({
        components: { STThumbnail },
        setup: () => ({ leiding, memberColor }),
        template: `
            <div class="st-thumbnail-stories-row">
                <STThumbnail :src="leiding" radius="circle" size="large" />
                <STThumbnail initials="AM" :color="memberColor" radius="circle" size="large" />
                <STThumbnail :src="leiding" radius="circle" size="large" badge="clock" badge-variant="gray" />
                <STThumbnail initials="AM" :color="memberColor" radius="circle" size="large" badge="canceled" badge-variant="error" />
                <STThumbnail initials="AM" :color="memberColor" radius="circle" />
            </div>
        `,
    }),
};

/** Move the mouse over a thumbnail to see the icon. */
export const HoverIcon: Story = {
    name: 'Hover icon and loading',
    render: () => ({
        components: { STThumbnail },
        setup: () => ({ leiding, memberColor }),
        template: `
            <div class="st-thumbnail-stories-row">
                <STThumbnail :src="leiding" radius="circle" size="large" hover-icon="camera" />
                <STThumbnail initials="AM" :color="memberColor" radius="circle" size="large" hover-icon="camera" />
                <STThumbnail icon="camera" icon-size="large" variant="gray" radius="circle" size="large" hover-icon="camera" style="--block-width: 88px" />
                <STThumbnail :src="leiding" radius="circle" size="large" hover-icon="camera" loading />
                <STThumbnail :src="leiding" radius="circle" size="large" hover-icon="camera" badge="camera" badge-variant="gray" />
            </div>
        `,
    }),
};

export const Sizes: Story = {
    render: () => ({
        components: { STThumbnail },
        setup: () => ({ welpen, groupColor }),
        template: `
            <div style="display: grid; grid-template-columns: repeat(4, max-content); gap: 16px 24px; align-items: center">
                <STThumbnail :src="welpen" size="small" />
                <STThumbnail initials="JG" :color="groupColor" size="small" />
                <STThumbnail icon="group" size="small" />
                <STThumbnail icon="group" variant="gray" filled size="small" />
                <STThumbnail :src="welpen" size="medium" />
                <STThumbnail initials="JG" :color="groupColor" size="medium" />
                <STThumbnail icon="group" size="medium" />
                <STThumbnail icon="group" variant="gray" filled size="medium" />
                <STThumbnail :src="welpen" size="large" />
                <STThumbnail initials="JG" :color="groupColor" size="large" />
                <STThumbnail icon="group" size="large" />
            </div>`,
    }),
};

/**
 * Use the touch emulation of the browser to see the difference: 24 px instead of 20 px. The names stay aligned.
 */
export const LargerOnTouch: Story = {
    name: 'Larger on touch screens, in a menu',
    render: () => ({
        components: { STMenu, STMenuItem, STThumbnail },
        setup: () => ({ welpen, groupColor, paymentLogo }),
        template: `
            <STMenu label="Voorbeeld">
                <STMenuItem label="Welpen" check="checkbox" checked><template #left><STThumbnail :src="welpen" larger-on-touch /></template></STMenuItem>
                <STMenuItem label="Jong Givers" check="checkbox"><template #left><STThumbnail initials="JG" :color="groupColor" larger-on-touch /></template></STMenuItem>
                <STMenuItem label="Kaart" check="checkbox"><template #left><STThumbnail :src="paymentLogo" larger-on-touch /></template></STMenuItem>
                <STMenuItem label="Overschrijving" check="checkbox"><template #left><STThumbnail icon="bank" variant="gray" larger-on-touch /></template></STMenuItem>
            </STMenu>`,
    }),
};

export const Initials: Story = {
    name: 'Initials in the color of a resource',
    render: () => ({
        components: { STThumbnail },
        setup: () => ({ groupColor, memberColor, organizationColor }),
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <div v-for="size in ['small', 'medium', 'large']" :key="size" style="display: flex; gap: 12px; align-items: center">
                    <STThumbnail initials="K" :size="size" />
                    <STThumbnail initials="JG" :color="groupColor" :size="size" />
                    <STThumbnail initials="E" :color="memberColor" :size="size" />
                    <STThumbnail initials="SSJ" :color="organizationColor" :size="size" />
                </div>
            </div>`,
    }),
};

export const FallbackOrder: Story = {
    name: 'Fallback order: image, initials, icon',
    render: () => ({
        components: { STThumbnail },
        setup: () => ({ welpen, groupColor, broken: 'data:image/png;base64,invalid' }),
        template: `
            <div style="display: grid; gap: 12px; font-size: 14px">
                <span style="display: inline-flex; gap: 8px; align-items: center"><STThumbnail :src="welpen" initials="W" :color="groupColor" icon="group" /><span>Afbeelding</span></span>
                <span style="display: inline-flex; gap: 8px; align-items: center"><STThumbnail initials="W" :color="groupColor" icon="group" /><span>Geen afbeelding: initialen</span></span>
                <span style="display: inline-flex; gap: 8px; align-items: center"><STThumbnail :src="broken" initials="W" :color="groupColor" icon="group" /><span>Afbeelding laadt niet: initialen</span></span>
                <span style="display: inline-flex; gap: 8px; align-items: center"><STThumbnail icon="group" /><span>Geen afbeelding of initialen: icoon</span></span>
                <span style="display: inline-flex; gap: 8px; align-items: center"><STThumbnail /><span>Niets: geen thumbnail</span></span>
            </div>`,
    }),
};

export const FallbackIcon: Story = {
    name: 'Image that fails to load, with a fallback icon',
    args: { src: 'data:image/png;base64,invalid', icon: 'group' },
};

export const OwnSvg: Story = {
    name: 'Own svg, in the given color',
    args: { src: undefined, svg: materialIcons[0].svg, color: organizationColor, size: 'large' },
};

export const Empty: Story = {
    name: 'Without image, initials or icon',
    args: { src: undefined },
};

export const LargeVariants: Story = {
    name: 'Large: variants, badges, counts and progress',
    render: () => ({
        components: { STThumbnail },
        setup: () => ({ welpen, groupColor }),
        template: `
            <div style="display: grid; gap: 20px">
                <div style="display: flex; gap: 20px; align-items: center">
                    <STThumbnail v-for="variant in [undefined, 'secondary', 'tertiary', 'success', 'warning', 'error', 'gray', 'transparent']" :key="variant ?? 'primary'" icon="email" :variant="variant" size="large" />
                </div>
                <div style="display: flex; gap: 20px; align-items: center">
                    <STThumbnail :src="welpen" badge="dot" badge-variant="success" size="large" />
                    <STThumbnail initials="JG" :color="groupColor" badge="clock" size="large" />
                    <STThumbnail initials="JG" :color="groupColor" badge="lock" size="large" />
                    <STThumbnail icon="key" badge="add" size="large" />
                    <STThumbnail icon="company" variant="gray" badge="success" badge-variant="success" size="large" />
                    <STThumbnail icon="logout" variant="error" badge="power" size="large" />
                </div>
                <div style="display: flex; gap: 20px; align-items: center">
                    <STThumbnail icon="membership-filled" variant="gray" :count="3" size="large" />
                    <STThumbnail icon="basket" variant="gray" :count="12" size="large" />
                    <STThumbnail icon="gift" variant="gray" :count="1250" size="large" />
                    <STThumbnail :src="welpen" :count="2" size="large" />
                </div>
                <div style="display: flex; gap: 20px; align-items: center">
                    <STThumbnail icon="group" variant="gray" :progress="0.25" size="large" />
                    <STThumbnail icon="group" variant="gray" :progress="0.5" size="large" />
                    <STThumbnail icon="group" variant="gray" :progress="1" size="large" />
                    <STThumbnail :src="welpen" :progress="0.75" size="large" />
                </div>
            </div>`,
    }),
};

export const BesideText: Story = {
    name: 'Beside a name',
    render: () => ({
        components: { STThumbnail },
        setup: () => ({ welpen, groupColor }),
        template: `
            <div style="display: grid; gap: 12px; font-size: 14px">
                <span style="display: inline-flex; gap: 6px; align-items: center"><STThumbnail :src="welpen" size="small" /><span>Welpen</span></span>
                <span style="display: inline-flex; gap: 6px; align-items: center"><STThumbnail initials="JG" :color="groupColor" size="small" /><span>Jong Givers</span></span>
                <span style="display: inline-flex; gap: 8px; align-items: center; font-size: 16px"><STThumbnail :src="welpen" /><span>Welpen</span></span>
                <span style="display: inline-flex; gap: 8px; align-items: center; font-size: 16px"><STThumbnail initials="JG" :color="groupColor" /><span>Jong Givers</span></span>
                <span style="display: inline-flex; gap: 8px; align-items: center; font-size: 16px"><STThumbnail icon="group" /><span>Groep zonder foto, met icoon</span></span>
            </div>`,
    }),
};

/**
 * A logo that keeps a margin, such as the logo of a payment method or a credit card.
 */
export const ContainedImage: Story = {
    name: 'Large: logo with a margin',
    render: () => ({
        components: { STThumbnail },
        setup: () => ({ paymentLogo }),
        template: `
            <div style="display: flex; gap: 20px; align-items: center">
                <STThumbnail :src="paymentLogo" fit="contain" variant="gray" icon="card" size="large" />
                <STThumbnail :src="paymentLogo" fit="contain" variant="white" icon="card" size="large" />
                <STThumbnail :src="paymentLogo" fit="contain" variant="gray" icon="card" badge="success" badge-variant="success" size="large" />
                <STThumbnail :src="paymentLogo" fit="contain" variant="error" icon="card" badge="error" badge-variant="error" size="large" />
                <STThumbnail :src="paymentLogo" fit="full" size="large" />
                <STThumbnail :src="paymentLogo" fit="full" variant="primary" badge="clock" size="large" />
                <STThumbnail :src="paymentLogo" fit="contain" variant="gray" size="medium" />
                <STThumbnail :src="paymentLogo" fit="contain" variant="gray" size="small" />
            </div>`,
    }),
};

/**
 * Each legacy avatar of @stamhoofd/components (markup copied, colors as v-color sets them) next to the STThumbnail that replaces it.
 */
export const LegacyComparison: Story = {
    name: 'Next to the legacy avatars',
    render: () => ({
        components: { STThumbnail },
        setup: () => ({
            paymentLogo,
            leiding,
        }),
        template: `
            <div class="legacy-comparison">
                <span class="header">Component</span><span class="header">Legacy</span><span class="header">STThumbnail</span><span class="header">Verschil</span>

                <span>Foto in IconContainer, 28 px</span>
                <figure class="style-image-with-icon" style="--block-width: 28px">
                    <div class="image-component" style="overflow: hidden"><img :src="leiding" style="display: block; width: 100%"></div>
                </figure>
                <STThumbnail :src="leiding" radius="fixed" size="large" style="--block-width: 28px" />
                <span class="note">-</span>

                <span>IconContainer</span>
                <figure class="style-image-with-icon error">
                    <figure><span class="icon small email" /></figure>
                </figure>
                <STThumbnail icon="email" variant="error" size="large" />
                <span class="note">Icoon in het midden, legacy 1,5 px naar rechts</span>

                <span>IconContainer (aside-icon)</span>
                <figure class="style-image-with-icon">
                    <figure><span class="icon small key" /></figure>
                    <aside><span class="icon tiny add" /></aside>
                </figure>
                <STThumbnail icon="key" badge="add" size="large" />
                <span class="note">Badge met stroke-effect in plaats van een cirkel (STA-1895). Icoon in het midden, legacy 1,5 px naar rechts</span>

                <span>IconContainer (aside met small stroke)</span>
                <figure class="style-image-with-icon error">
                    <figure><span class="icon small email" /></figure>
                    <aside><span class="icon small stroke unlock" /></aside>
                </figure>
                <STThumbnail icon="email" variant="error" badge="unlock" badge-variant="error" badge-size="medium" badge-outlined size="large" />
                <span class="note">Icoon in het midden, legacy 1,5 px naar rechts</span>

                <span>PaymentMethodIcon (logo)</span>
                <figure class="style-image-with-icon gray">
                    <figure><img :src="paymentLogo"></figure>
                </figure>
                <STThumbnail :src="paymentLogo" fit="contain" variant="gray" size="large" />
                <span class="note">-</span>

                <span>PaymentMethodIcon (Bancontact Pay)</span>
                <figure class="style-image-with-icon white">
                    <figure><img :src="paymentLogo"></figure>
                </figure>
                <STThumbnail :src="paymentLogo" fit="contain" variant="white" size="large" />
                <span class="note">-</span>

                <span>PaymentMethodIcon (icoon)</span>
                <figure class="style-image-with-icon">
                    <figure><span class="icon bank" /></figure>
                </figure>
                <STThumbnail icon="bank" icon-size="large" size="large" />
                <span class="note">Icoon in het midden, legacy 1,5 px naar rechts</span>

                <span>PaymentRow (type en status)</span>
                <figure class="style-image-with-icon gray">
                    <figure><img :src="paymentLogo"></figure>
                    <aside><span class="icon tiny stroke primary undo" /><span class="icon disabled tiny red stroke" /></aside>
                </figure>
                <STThumbnail :src="paymentLogo" fit="contain" variant="gray" :badges="[{ icon: 'undo', variant: 'primary' }, { icon: 'disabled', variant: 'error' }]" size="large" />
                <span class="note">-</span>

                <span>PaymentMandateIcon</span>
                <figure class="style-image-with-icon gray">
                    <figure><img :src="paymentLogo"></figure>
                    <aside><span class="icon small success green" /></aside>
                </figure>
                <STThumbnail :src="paymentLogo" fit="contain" variant="gray" badge="success" badge-variant="success" badge-size="medium" size="large" />
                <span class="note">-</span>

                <span>BalanceItemIcon</span>
                <figure class="style-image-with-icon gray">
                    <figure><span class="icon small membership-filled" /></figure>
                    <aside><span class="style-bubble primary">3</span></aside>
                </figure>
                <STThumbnail icon="membership-filled" variant="gray" size="large" :count="3" />
                <span class="note">Icoon in het midden, legacy 1,5 px naar rechts</span>
            </div>`,
    }),
};
