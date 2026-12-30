import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STButton from '../actions/STButton.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import STCard from './STCard.vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STListItemTitle from './STListItemTitle.vue';

const components: Record<string, any> = { STCard, STButton, STThumbnail, STList, STListItem };

const meta = {
    title: 'Layout/STCard',
    component: STCard,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een kader rond inhoud die samen hoort: een stap van een instelling, een formulier of een lijst. Zet verwante kaarten onder elkaar in een `STCardGroup`.',
                    '',
                    'Een kaart met `selectable` is één knop met een pijl. Zet daarin geen andere knoppen of invoervelden: toon de actie als tekst in het `right`-slot. Een `STList` rechtstreeks in de kaart loopt van rand tot rand.',
                    '',
                    'Verhuisd uit `@stamhoofd/components`. Gebruik `align="center"` in plaats van de klasse `center`.',
                ].join('\n'),
            },
        },
    },
    args: {
        title: 'Alle leden synchroniseren',
        description: 'Stuur alle leden opnieuw door naar je mailinglijst.',
    },
} satisfies Meta<typeof STCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STCard v-bind="args">
                <template #left><STThumbnail icon="sync" variant="primary" size="large" /></template>
                <template #right><STButton variant="primary" icon="sync">Synchroniseren</STButton></template>
            </STCard>`,
    }),
};

/** The whole card is one button with an arrow. The action in the right slot is text, not a second button. */
export const Selectable: Story = {
    args: { selectable: true, title: 'Doelgroep', description: 'Leden en ouders' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STCard v-bind="args">
                <template #left><STThumbnail icon="group" variant="success" size="large" /></template>
                <template #right><span class="button text">Wijzigen</span></template>
            </STCard>`,
    }),
};

export const Disabled: Story = {
    args: { selectable: true, disabled: true, title: 'Doelgroep', description: 'Koppel eerst een account.' },
    render: Selectable.render,
};

/** Without a header, the card is only a frame around its content. */
export const ContentOnly: Story = {
    args: { title: '', description: '' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STCard v-bind="args">
                <p>Je ontvangt een e-mail zodra de synchronisatie klaar is.</p>
                <STButton>Bekijk resultaat</STButton>
            </STCard>`,
    }),
};

/** An STList directly in the card runs from border to border and moves closer to the top and bottom border. */
export const WithList: Story = {
    args: { title: '', description: '' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STCard v-bind="args">
                <STList>
                    <STListItem :selectable="true">
                        <h3 class="style-title-list">Weekendticket</h3>
                        <p class="style-description-small">Naam en e-mailadres</p>
                    </STListItem>
                    <STListItem :selectable="true">
                        <h3 class="style-title-list">Dagticket</h3>
                        <p class="style-description-small">Geen gegevens</p>
                    </STListItem>
                </STList>
            </STCard>`,
    }),
};

/** Below a header, the list starts at its normal place. */
export const TitleWithList: Story = {
    args: { title: 'Deelnemers', description: '' },
    render: WithList.render,
};

/** For a card with a single number or statement. */
export const Centered: Story = {
    args: { title: '', description: '', align: 'center' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STCard v-bind="args" style="max-width: 200px">
                <p class="style-title-list">124</p>
                <p class="style-description-small">Toegevoegd</p>
            </STCard>`,
    }),
};

/** A long title and description wrap, and the right slot keeps its width. */
export const LongContent: Story = {
    args: {
        selectable: true,
        title: 'Een heel lange titel die over meerdere regels loopt omdat de vertaling erg lang is in deze taal',
        description: 'Nieuwsbrief, Activiteiten, Oudercomité, Leiding, Oud-leiding, Sympathisanten, Vrijwilligers en nog veel meer keuzes die niet op één regel passen',
    },
    render: Selectable.render,
};

export const Phone: Story = {
    globals: { viewport: { value: 'phone', isRotated: false } },
    args: LongContent.args,
    render: Selectable.render,
};

/** For a list inside a row of another list. The title is a small label above the border. */
export const SmallTitleAbove: Story = {
    args: { title: 'Niet beschikbare betaalmethodes', titlePosition: 'above', description: '', size: 'small' },
    render: args => ({
        components: { ...components, STListItemTitle, STSecondaryText },
        setup: () => ({ args }),
        template: `
            <STCard v-bind="args">
                <STList>
                    <STListItem left-align="center">
                        <template #left><STThumbnail icon="card" variant="gray" /></template>
                        <STListItemTitle title="Bancontact" size="small" :level="4" />
                        <STSecondaryText label="Stripe kijkt je gegevens na" />
                    </STListItem>
                    <STListItem left-align="center">
                        <template #left><STThumbnail icon="card" variant="gray" /></template>
                        <STListItemTitle title="iDEAL" size="small" :level="4" />
                        <STSecondaryText label="Niet beschikbaar in jouw land" />
                    </STListItem>
                </STList>
            </STCard>`,
    }),
};

/** On a phone, the card runs from one side of the screen to the other. */
export const PhoneEdge: Story = {
    name: 'Phone, from edge to edge',
    globals: { viewport: { value: 'phone', isRotated: false } },
    args: { title: 'Omzet', description: 'Van de afgelopen 7 dagen', smartphoneLayout: 'edge' },
};
