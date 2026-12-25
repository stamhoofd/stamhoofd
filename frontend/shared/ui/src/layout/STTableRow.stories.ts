import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STSecondaryText from '#typography/STSecondaryText.vue';
import STTag from '#typography/STTag.vue';
import STThumbnail from '#typography/STThumbnail.vue';
import STTableRow from './STTableRow.vue';
import STTableRowFooter from './STTableRowFooter.vue';
import STTableRowTitle from './STTableRowTitle.vue';

const components = { STTableRow, STTableRowTitle, STTableRowFooter, STSecondaryText, STTag, STThumbnail };

const meta = {
    title: 'Layout/STTableRow',
    component: STTableRow,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Plaats niet-interactieve inhoud in het standaardslot en bind de selectie met v-model:selected. De checkbox en de rijactie hebben elk een eigen label. De lijst bepaalt welke rijen `range` selecteert en hoelang `contextual` actief blijft.',
            },
        },
    },
    args: {
        label: 'Open Lotte Peeters',
        selectionLabel: 'Selecteer Lotte Peeters',
    },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRow v-bind="args">
                <STTableRowTitle title="Lotte Peeters" suffix="#1047" value="€ 46">
                    <template #right>
                        <STSecondaryText icon="warning" variant="warning" label="Nog € 5" />
                    </template>
                </STTableRowTitle>
                <STSecondaryText label="2x Spaghetti · Volwassene\n1x Spaghetti · Kind\n2x Dessertbuffet" />
                <STSecondaryText icon="feedback-line" label="Graag de saus apart verpakken." />
                <STTableRowFooter>
                    <STTag icon="new" variant="primary" label="Nieuw" />
                    <STTag icon="date-time" label="za 13 mrt, 18:00 - 18:30" />
                    <STTag icon="location" label="Afhalen · Sporthal De Linde" />
                </STTableRowFooter>
            </STTableRow>
        `,
    }),
} satisfies Meta<typeof STTableRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Selected: Story = { args: { selected: true } };

/** While the context menu of the row is open. */
export const Contextual: Story = { args: { contextual: true } };
export const WithoutSelection: Story = { args: { selectionLabel: undefined } };

/** The list has no checkboxes on a phone, until the user starts selecting. */
export const Phone: Story = {
    args: { selectionLabel: undefined },
    globals: { viewport: { value: 'phone', isRotated: false } },
};

export const LongContent: Story = {
    args: { label: 'Open Familie Janssens-Verbruggen en Van den Broeck', selectionLabel: 'Selecteer Familie Janssens-Verbruggen en Van den Broeck' },
    globals: { viewport: { value: 'phone', isRotated: false } },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRow v-bind="args">
                <STTableRowTitle title="Familie Janssens-Verbruggen en Van den Broeck" suffix="#1045" value="€ 1.134,50">
                    <template #right>
                        <STSecondaryText icon="warning" variant="warning" label="Niet betaald" />
                    </template>
                </STTableRowTitle>
                <STSecondaryText label="4x Spaghetti · Volwassene · Extra kaas · Glutenvrije pasta\n3x Spaghetti · Kind\n1x Spaghetti · Vegetarisch\n+ 2 andere artikels" />
                <STSecondaryText icon="feedback-line" label="We komen met acht personen, graag één lange tafel. Eén van de kinderen heeft een notenallergie." />
                <STTableRowFooter>
                    <STTag icon="box" variant="tertiary" label="Ligt klaar" />
                    <STTag icon="date-time" label="za 13 mrt, 18:00 - 18:30" />
                    <STTag icon="location" label="Leveren · Burgemeester Vandenbroeckstraat 112, Gent" />
                </STTableRowFooter>
            </STTableRow>
        `,
    }),
};

/** Rows sit directly below each other: a line separates them and selected rows join. */
export const AdjacentRows: Story = {
    render: () => ({
        components,
        template: `
            <STTableRow label="Open Lotte Peeters" selection-label="Selecteer Lotte Peeters" selected>
                <STTableRowTitle title="Lotte Peeters" suffix="#1047" value="€ 46" />
            </STTableRow>
            <STTableRow label="Open Jan De Smet" selection-label="Selecteer Jan De Smet" selected>
                <STTableRowTitle title="Jan De Smet" suffix="#1046" value="€ 12" />
            </STTableRow>
            <STTableRow label="Open Sofie Maes" selection-label="Selecteer Sofie Maes">
                <STTableRowTitle title="Sofie Maes" suffix="#1045" value="€ 24" />
            </STTableRow>
            <STTableRow label="Open Tom Claes" selection-label="Selecteer Tom Claes">
                <STTableRowTitle title="Tom Claes" suffix="#1044" value="€ 22" />
            </STTableRow>
        `,
    }),
};

export const Member: Story = {
    args: { label: 'Open Nora Peeters', selectionLabel: 'Selecteer Nora Peeters' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRow v-bind="args">
                <STTableRowTitle title="Nora Peeters" value="8 jaar" />
                <STSecondaryText icon="calendar" label="Inschrijvingsdatum: 24 december 2026" />
                <STTableRowFooter>
                    <STTag icon="label" label="Geboortedatum: 10/03/2018" />
                </STTableRowFooter>
            </STTableRow>
        `,
    }),
};

/** Without a photo, STThumbnail shows the initials. */
export const WithThumbnail: Story = {
    args: { label: 'Open Nora Peeters', selectionLabel: 'Selecteer Nora Peeters' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRow v-bind="args">
                <template #left>
                    <STThumbnail size="large" radius="circle" initials="N" color="#006622" />
                </template>
                <STTableRowTitle title="Nora Peeters" value="8 jaar" />
                <STSecondaryText icon="calendar" label="Inschrijvingsdatum: 24 december 2026" />
            </STTableRow>
        `,
    }),
};

export const Payment: Story = {
    args: { label: 'Open Lotte Peeters', selectionLabel: 'Selecteer Lotte Peeters' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRow v-bind="args">
                <STTableRowTitle title="Lotte Peeters" value="€ 45">
                    <template #left>
                        <STThumbnail size="large" icon="bank" variant="gray" />
                    </template>
                </STTableRowTitle>
                <STSecondaryText label="Overschrijving" />
                <STSecondaryText label="Aangemaakt op: 24/12/2026" />
                <STTableRowFooter>
                    <STTag icon="label" label="Type: Betaling" />
                </STTableRowFooter>
            </STTableRow>
        `,
    }),
};

export const Organization: Story = {
    args: { label: 'Open Scouts Rode Vos', selectionLabel: 'Selecteer Scouts Rode Vos' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRow v-bind="args">
                <STTableRowTitle title="Scouts Rode Vos" suffix="rode-vos">
                    <template #left>
                        <STThumbnail size="large" initials="SRV" icon="group" />
                    </template>
                </STTableRowTitle>
                <STSecondaryText label="Gent" />
                <STSecondaryText label="Type: Jeugdbeweging" />
            </STTableRow>
        `,
    }),
};
