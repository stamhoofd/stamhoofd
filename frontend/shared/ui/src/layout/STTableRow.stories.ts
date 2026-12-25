import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STFactLine from '#typography/STFactLine.vue';
import STSecondaryText from '#typography/STSecondaryText.vue';
import STTag from '#typography/STTag.vue';
import STThumbnail from '#typography/STThumbnail.vue';
import STTableRow from './STTableRow.vue';
import STTableRowTitle from './STTableRowTitle.vue';

const components = { STTableRow, STTableRowTitle, STFactLine, STSecondaryText, STTag, STThumbnail };

const meta = {
    title: 'Layout/STTableRow',
    component: STTableRow,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Een rij van een tabel in lijstweergave. Plaats een STTableRowTitle in het standaardslot, een grote STThumbnail in #left, en bind de selectie met v-model:selected. De checkbox en de rijactie hebben elk een eigen label. De lijst bepaalt welke rijen `range` selecteert en hoelang `contextual` actief blijft.',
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
                <STTableRowTitle title="Lotte Peeters" suffix="#1047">
                    <template #description>
                        <STSecondaryText label="2x Spaghetti · Volwassene\n1x Spaghetti · Kind\n2x Dessertbuffet" />
                        <STSecondaryText icon="feedback-line" label="Graag de saus apart verpakken." />
                    </template>
                    <template #right>
                        <STTag icon="warning" variant="warning" label="Nog € 5" />
                        <STTag icon="bag" label="za 13 mrt, 18:00 - 18:30" />
                    </template>
                </STTableRowTitle>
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

export const TitleOnly: Story = {
    render: args => ({
        components,
        setup: () => ({ args }),
        template: '<STTableRow v-bind="args"><STTableRowTitle title="Lotte Peeters" /></STTableRow>',
    }),
};

export const LongContent: Story = {
    args: { label: 'Open Familie Janssens-Verbruggen en Van den Broeck', selectionLabel: undefined },
    globals: { viewport: { value: 'phone', isRotated: false } },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRow v-bind="args">
                <STTableRowTitle title="Familie Janssens-Verbruggen en Van den Broeck" suffix="#1045" value="€ 1.134,50">
                    <template #description>
                        <STSecondaryText label="4x Spaghetti · Volwassene · Extra kaas · Glutenvrije pasta\n3x Spaghetti · Kind\n1x Spaghetti · Vegetarisch\n+ 2 andere artikels" />
                        <STSecondaryText icon="feedback-line" label="We komen met acht personen, graag één lange tafel. Eén van de kinderen heeft een notenallergie." />
                    </template>
                    <template #right>
                        <STTag icon="box" variant="tertiary" label="Ligt klaar" />
                        <STTag icon="truck" label="za 13 mrt, 18:00 - 18:30" />
                        <STTag icon="location" label="Burgemeester Vandenbroeckstraat 112, Gent" />
                    </template>
                </STTableRowTitle>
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
                <STTableRowTitle title="Nora Peeters" suffix="8 jaar" note="12 sep 2026">
                    <template #description>
                        <STFactLine :facts="[{ value: 'Kapoenen' }, { value: 'Verminderd tarief' }]" />
                    </template>
                    <template #right>
                        <STTag icon="warning" variant="warning" label="Nog € 40" />
                    </template>
                </STTableRowTitle>
            </STTableRow>
        `,
    }),
};

/** Rows sit directly below each other: a line from the start of the text separates them, and selected rows join. */
export const AdjacentRows: Story = {
    render: () => ({
        components,
        setup: () => ({
            rows: [
                { title: 'Lotte Peeters', suffix: '#1047', value: '€ 46', selected: true },
                { title: 'Jan De Smet', suffix: '#1046', value: '€ 12', selected: true },
                { title: 'Sofie Maes', suffix: '#1045', value: '€ 24', selected: false },
                { title: 'Tom Claes', suffix: '#1044', value: '€ 22', selected: false },
                { title: 'Nora Willems', suffix: '#1043', value: '€ 8', selected: false },
            ],
        }),
        template: `
            <STTableRow v-for="{ selected, ...row } of rows" :key="row.suffix" :label="'Open ' + row.title" :selection-label="'Selecteer ' + row.title" :selected="selected">
                <template #left>
                    <STThumbnail size="large" icon="card" variant="gray" />
                </template>
                <STTableRowTitle v-bind="row">
                    <template #description>
                        <STFactLine :facts="[{ value: 'Bancontact' }, { value: '10 dec' }]" />
                    </template>
                </STTableRowTitle>
            </STTableRow>
        `,
    }),
};
