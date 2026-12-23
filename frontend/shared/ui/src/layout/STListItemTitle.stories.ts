import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STButton from '../actions/STButton.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STTag from '../typography/STTag.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import { kapoenen, welpen } from '../../tests/sampleImages.ts';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STListItemArrow from './STListItemArrow.vue';
import STListItemTitle from './STListItemTitle.vue';

const meta = {
    title: 'Layout/STListItemTitle',
    component: STListItemTitle,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'De titel van een rij in een `STList`, met een optionele regel erboven (`prefix`) en tekst of een tag erachter (`suffix`). Vervangt `<h3 class="style-title-list">` en `<p class="style-title-prefix-list">`. Zet beschrijvingen eronder met `STSecondaryText`.',
            },
        },
    },
    args: {
        title: 'Kapoenen',
        level: 3,
        size: 'medium',
        bold: false,
    },
    render: args => ({
        components: { STList, STListItem, STListItemTitle },
        setup: () => ({ args }),
        template: '<STList><STListItem><STListItemTitle v-bind="args" /></STListItem></STList>',
    }),
} satisfies Meta<typeof STListItemTitle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** A small uppercase line above the title, such as the organization or the type of the row. */
export const WithPrefix: Story = {
    args: {
        prefix: 'Scouts Sint-Jan',
    },
};

/** Secondary text right after the title, such as a period. */
export const WithSuffix: Story = {
    args: {
        suffix: '2026-2027',
    },
};

/** The suffix slot shows a tag next to the title. */
export const WithTag: Story = {
    render: args => ({
        components: { STList, STListItem, STListItemTitle, STTag },
        setup: () => ({ args }),
        template: `
            <STList><STListItem>
                <STListItemTitle v-bind="args">
                    <template #suffix><STTag icon="success" variant="success" label="Standaard" /></template>
                </STListItemTitle>
            </STListItem></STList>`,
    }),
};

/** A long title wraps beside the tag, which keeps its width. */
export const LongTitleWithTag: Story = {
    args: {
        title: 'Kookatelier voor kinderen en hun grootouders in het ontmoetingscentrum naast de bibliotheek',
    },
    render: WithTag.render,
};

/** Descriptions go below the title as STSecondaryText. The title adds the space above the first one. */
export const WithDescription: Story = {
    args: {
        prefix: 'Scouts Sint-Jan',
    },
    render: args => ({
        components: { STList, STListItem, STListItemTitle, STSecondaryText },
        setup: () => ({ args }),
        template: `
            <STList><STListItem>
                <STListItemTitle v-bind="args" />
                <STSecondaryText label="6 - 8 jaar" />
                <STSecondaryText label="24 leden" />
            </STListItem></STList>`,
    }),
};

/** For rows that stand on their own, such as an activity with a cover photo. */
export const Large: Story = {
    args: {
        title: 'Weekend in de Ardennen',
        size: 'large',
    },
    render: WithDescription.render,
};

/** Emphasises a row among its neighbours, such as an unread notification. */
export const Bold: Story = {
    args: {
        title: 'Nieuwe inschrijving voor Welpen',
        bold: true,
    },
};

/** A long title wraps over several lines. */
export const LongTitle: Story = {
    args: {
        prefix: 'Vereniging voor jeugdwerk en natuurbeleving in de Kempen',
        title: 'Kookatelier voor kinderen en hun grootouders in het ontmoetingscentrum naast de bibliotheek, elke tweede zaterdag van de maand',
        suffix: '2026-2027',
    },
};

/**
 * A complete list that only uses components of the design system: a thumbnail on the left (`leftAlign="center"`), a title
 * with prefix and descriptions, and a tag, a button and an arrow on the right (`rightLayout="stack"`).
 */
export const CompleteList: Story = {
    render: () => ({
        components: { STButton, STList, STListItem, STListItemArrow, STListItemTitle, STSecondaryText, STTag, STThumbnail },
        setup: () => ({ kapoenen, welpen }),
        template: `
            <STList>
                <STListItem :selectable="true" left-align="center" right-layout="stack">
                    <template #left><STThumbnail :src="kapoenen" size="large" /></template>
                    <STListItemTitle prefix="Scouts Sint-Jan" title="Kapoenen" suffix="2026-2027" />
                    <STSecondaryText label="6 - 8 jaar" />
                    <STSecondaryText label="24 leden" />
                    <template #right>
                        <STTag icon="success" variant="success" label="Open" />
                        <STListItemArrow />
                    </template>
                </STListItem>
                <STListItem :selectable="true" left-align="center" right-layout="stack">
                    <template #left><STThumbnail :src="welpen" size="large" /></template>
                    <STListItemTitle prefix="Scouts Sint-Jan" title="Welpen" suffix="2026-2027" />
                    <STSecondaryText label="8 - 11 jaar" />
                    <STSecondaryText icon="warning" variant="warning" label="Volzet: nog 3 leden op de wachtlijst" />
                    <template #right>
                        <STTag icon="clock" variant="warning" label="Wachtlijst" />
                        <STListItemArrow />
                    </template>
                </STListItem>
                <STListItem left-align="center" right-layout="stack">
                    <template #left><STThumbnail initials="JG" color="#168163" size="large" /></template>
                    <STListItemTitle prefix="Scouts Sint-Jan" title="Jonggivers en givers die samen op zomerkamp vertrekken naar de Ardennen" />
                    <STSecondaryText label="11 - 17 jaar" />
                    <template #right>
                        <STButton variant="text" size="small" icon="edit">Wijzigen</STButton>
                        <STButton variant="icon" icon="trash" label="Verwijderen" />
                    </template>
                </STListItem>
            </STList>`,
    }),
};

/** For a list inside a row, such as in a small STCard. The left slot holds a thumbnail when there is no room for the left slot of the row. */
export const SmallWithThumbnail: Story = {
    args: {
        title: 'Bancontact',
        size: 'small',
        level: 4,
    },
    render: args => ({
        components: { STList, STListItem, STListItemTitle, STSecondaryText, STThumbnail },
        setup: () => ({ args }),
        template: `
            <STList><STListItem>
                <STListItemTitle v-bind="args">
                    <template #left><STThumbnail icon="card" variant="gray" /></template>
                </STListItemTitle>
                <STSecondaryText label="Stripe kijkt je gegevens na" />
            </STListItem></STList>`,
    }),
};
