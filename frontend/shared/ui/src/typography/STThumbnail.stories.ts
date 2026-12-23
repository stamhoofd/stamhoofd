import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { leiding, paymentLogo, welpen } from '../../tests/sampleImages.ts';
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
                    '- `small` (14 px) in een filterpill en `medium` (20 px, standaard, zoals de groepsiconen in de zijbalk) in een lijst met waarden. Initialen tonen de eerste twee letters, zodat een groep overal dezelfde letters heeft; een icoon is grijs, zonder vierkant, zodat namen uitgelijnd blijven.',
                    '- `large` (36 px) voor de titel van een rij, zoals de bestaande avatars (`GroupAvatar`, `OrganizationAvatar`, `MemberIcon`, `IconContainer`). Initialen tonen tot drie letters, een icoon staat op een gekleurd vierkant en `badge` toont een icoon rechtsonder. `count` toont in plaats daarvan een [STCountBadge](/docs/typography-stcountbadge--docs) met een aantal, zoals het aantal stuks van een item. De maat volgt `--block-width`, zoals de bestaande avatars: kleiner op smalle schermen en in menu\'s.',
                    '',
                    'Voor de exacte look van de legacy betaalmethodes en domiciliëringen: `icon-size="large"` toont het icoon op 24 px, `badges` zet meerdere iconen onder elkaar (zoals het type en de status van een betaling) en `badge-size="medium"` toont een icoon van 20 px op een cirkel.',
                    '',
                    '`fit="contain"` toont een afbeelding kleiner (24 px bij `large`) met een marge in de kleur van `variant` rond, zoals het logo van een betaalmethode. `variant="white"` geeft een wit vierkant met een lichte schaduw. `radius="fixed"` houdt de hoeken op 9 px, ook als het vierkant kleiner is, zoals bij de bestaande foto\'s en logo\'s.',
                    '',
                    '`color` geeft het vierkant de tint van een resource (een hexkleur). De kleur afleiden uit een groep, vereniging of lid gebeurt in `@stamhoofd/components`. `variant` kiest een vaste kleur, zoals `gray` of `error` voor een icoon. Initialen en de badge zijn decoratief: de naam en de status staan in de tekst ernaast.',
                    '',
                    'Gebruik STThumbnail niet voor een status zonder resource (gebruik [STIcon](/docs/typography-sticon--docs) met een `variant`), of voor een klikbare afbeelding: de thumbnail heeft geen eigen actie.',
                    '',
                    '```vue',
                    '<STThumbnail :src="group.squarePhotoUrl" :initials="initials.letters" :color="initials.color" size="small" />',
                    '<STThumbnail icon="email" variant="error" badge="add" size="large" />',
                    '<STThumbnail icon="basket" variant="gray" :count="3" size="large" />',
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

export const Sizes: Story = {
    render: () => ({
        components: { STThumbnail },
        setup: () => ({ welpen, groupColor }),
        template: `
            <div style="display: grid; grid-template-columns: repeat(3, max-content); gap: 16px 24px; align-items: center">
                <STThumbnail :src="welpen" size="small" />
                <STThumbnail initials="JG" :color="groupColor" size="small" />
                <STThumbnail icon="group" size="small" />
                <STThumbnail :src="welpen" size="medium" />
                <STThumbnail initials="JG" :color="groupColor" size="medium" />
                <STThumbnail icon="group" size="medium" />
                <STThumbnail :src="welpen" size="large" />
                <STThumbnail initials="JG" :color="groupColor" size="large" />
                <STThumbnail icon="group" size="large" />
            </div>`,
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

export const Empty: Story = {
    name: 'Without image, initials or icon',
    args: { src: undefined },
};

export const LargeVariants: Story = {
    name: 'Large: variants, badges and counts',
    render: () => ({
        components: { STThumbnail },
        setup: () => ({ welpen, groupColor }),
        template: `
            <div style="display: grid; gap: 20px">
                <div style="display: flex; gap: 20px; align-items: center">
                    <STThumbnail v-for="variant in [undefined, 'secondary', 'tertiary', 'success', 'warning', 'error', 'gray']" :key="variant ?? 'primary'" icon="email" :variant="variant" size="large" />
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
            welpen,
            paymentLogo,
            leiding,
            groupColor,
            memberColor,
            organizationColor,
            groupHue: { '--color-primary-hue': '140deg', '--color-primary-saturation-factor': '1' },
            memberHue: { '--color-primary-hue': '20deg', '--color-primary-saturation-factor': '1' },
            organizationHue: { '--color-primary-hue': '339deg', '--color-primary-saturation-factor': '0.67' },
        }),
        template: `
            <div class="legacy-comparison">
                <span class="header">Component</span><span class="header">Legacy</span><span class="header">STThumbnail</span><span class="header">Verschil</span>

                <span>GroupAvatar (initialen)</span>
                <figure class="style-image-with-icon st-color-directive" :style="groupHue">
                    <figure class="group-avatar"><div class="letter-logo st-color-directive" data-length="2" :style="groupHue">JG</div></figure>
                    <aside><span class="icon tiny dot green stroke" /></aside>
                </figure>
                <STThumbnail initials="JG" :color="groupColor" badge="dot" badge-variant="success" size="large" />
                <span class="note">Enkel anti-aliasing in de hoeken</span>

                <span>GroupAvatar (foto)</span>
                <figure class="style-image-with-icon white transparent">
                    <figure class="group-avatar"><div class="logo"><img :src="welpen"></div></figure>
                    <aside><span class="icon tiny clock stroke" /></aside>
                </figure>
                <STThumbnail :src="welpen" variant="white" badge="clock" size="large" />
                <span class="note">Enkel anti-aliasing in de hoeken</span>

                <span>GroupIconWithWaitingList</span>
                <figure class="style-image-with-icon">
                    <figure><span>JG</span></figure>
                    <aside><span class="icon tiny clock" /></aside>
                </figure>
                <STThumbnail initials="JG" badge="clock" size="large" />
                <span class="note">Legacy zet de letters 1,5 px rechts van het midden (de visuele correctie voor iconen raakt ook de letters van GroupIcon); STThumbnail centreert ze, zoals GroupAvatar. Badge met stroke-effect in plaats van een cirkel (STA-1895). Beide in de primaire kleur, zoals legacy</span>

                <span>OrganizationAvatar (initialen)</span>
                <figure class="organization-avatar"><div class="letter-logo st-color-directive" data-length="3" :style="organizationHue">SSJ</div></figure>
                <STThumbnail initials="SSJ" :color="organizationColor" size="large" />
                <span class="note">Twee letters: 14 px in plaats van 11,5 px, en onder 400 px breed een hoekstraal van een kwart van de breedte in plaats van 9 px: zoals GroupAvatar, legacy verschilt daarin per component</span>

                <span>OrganizationAvatar, PlatformAvatar (logo)</span>
                <figure class="organization-avatar"><div class="logo"><img :src="leiding"></div></figure>
                <STThumbnail :src="leiding" size="large" />
                <span class="note">Liggende logo's: cover in plaats van contain; donker logo kiest de wrapper. Onder 400 px breed een hoekstraal zoals GroupAvatar</span>

                <span>Foto in IconContainer, 28 px</span>
                <figure class="style-image-with-icon" style="--block-width: 28px">
                    <div class="image-component" style="overflow: hidden"><img :src="leiding" style="display: block; width: 100%"></div>
                </figure>
                <STThumbnail :src="leiding" radius="fixed" size="large" style="--block-width: 28px" />
                <span class="note">-</span>

                <span>MemberIcon</span>
                <figure class="style-image-with-icon st-color-directive" :style="memberHue">
                    <figure><span>E</span></figure>
                </figure>
                <STThumbnail initials="E" :color="memberColor" size="large" />
                <span class="note">Legacy zet de letter 1,5 px rechts van het midden (de visuele correctie voor iconen); STThumbnail centreert ze, zoals GroupAvatar</span>

                <span>IconContainer</span>
                <figure class="style-image-with-icon error">
                    <figure><span class="icon small email" /></figure>
                </figure>
                <STThumbnail icon="email" variant="error" size="large" />
                <span class="note">-</span>

                <span>IconContainer (aside-icon)</span>
                <figure class="style-image-with-icon">
                    <figure><span class="icon small key" /></figure>
                    <aside><span class="icon tiny add" /></aside>
                </figure>
                <STThumbnail icon="key" badge="add" size="large" />
                <span class="note">Badge met stroke-effect in plaats van een cirkel (STA-1895)</span>

                <span>CompanyIcon</span>
                <figure class="style-image-with-icon gray">
                    <figure><span class="icon small company" /></figure>
                    <aside><span class="icon tiny success green" /></aside>
                </figure>
                <STThumbnail icon="company" variant="gray" badge="success" badge-variant="success" size="large" />
                <span class="note">Badge met stroke-effect in plaats van een cirkel (STA-1895)</span>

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
                <span class="note">-</span>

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
                <span class="note">-</span>
            </div>`,
    }),
};
