import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STFactLine from '#typography/STFactLine.vue';
import STSecondaryText from '#typography/STSecondaryText.vue';
import STTag from '#typography/STTag.vue';
import STThumbnail from '#typography/STThumbnail.vue';
import STThumbnailStack from '#typography/STThumbnailStack.vue';
import STTableRowTitle from './STTableRowTitle.vue';

const components = { STTableRowTitle, STFactLine, STSecondaryText, STTag, STThumbnail, STThumbnailStack };
const phone = { viewport: { value: 'phone', isRotated: false } };

const meta = {
    title: 'Layout/STTableRowTitle',
    component: STTableRowTitle,
    tags: ['autodocs'],
    args: { title: 'Lotte Peeters' },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'De inhoud van een [STTableRow](/docs/layout-sttablerow--docs). Alles heeft een vaste plaats, zodat elke tabel er hetzelfde uitziet:',
                    '',
                    '- `title` en `suffix`: wie of wat het is, met een nummer of leeftijd. `#suffix` is voor iets kleins, zoals een [STThumbnailStack](/docs/typography-stthumbnailstack--docs)',
                    '- `#description`: grijze regels onder de titel, met [STFactLine](/docs/typography-stfactline--docs) voor korte gegevens en [STSecondaryText](/docs/typography-stsecondarytext--docs) voor een zin',
                    '- `#right`: een [STTag](/docs/typography-sttag--docs) voor wat aandacht vraagt. Toon geen tag voor de gewone toestand, zoals “Betaald”',
                    '- `value`: het bedrag of aantal waar de tabel om draait',
                    '- `note`: rustige tekst onder dat bedrag, of een datum op die plaats',
                ].join('\n'),
            },
        },
    },
} satisfies Meta<typeof STTableRowTitle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TitleOnly: Story = {};
export const Suffix: Story = { args: { suffix: '#1047' } };
export const SuffixThumbnails: Story = {
    args: { title: 'Scouts Sint-Jan Hasselt' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRowTitle v-bind="args">
                <template #suffix>
                    <STThumbnailStack size="medium">
                        <STThumbnail icon="group" variant="gray" filled />
                        <STThumbnail icon="basket" variant="gray" filled />
                    </STThumbnailStack>
                </template>
            </STTableRowTitle>`,
    }),
};
export const Code: Story = { args: { title: 'K7PX-29QM', monospace: true, note: '5 van 25 gebruikt' } };
export const Value: Story = { args: { suffix: '#1047', value: '€ 46' } };

/** Without a value, the note takes its place. */
export const NoteOnly: Story = { args: { note: '12 sep 2026' } };

export const OneLine: Story = {
    args: { suffix: '8 jaar' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRowTitle v-bind="args">
                <template #description><STFactLine :facts="[{ value: 'Kapoenen' }, { value: 'Verminderd tarief' }]" /></template>
            </STTableRowTitle>`,
    }),
};

export const SeveralLines: Story = {
    args: { suffix: '#1047', value: '€ 46' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRowTitle v-bind="args">
                <template #description>
                    <STSecondaryText label="2x Spaghetti · Volwassene\n1x Spaghetti · Kind" />
                    <STSecondaryText icon="feedback-line" label="Graag de saus apart verpakken." />
                    <STFactLine :facts="[{ label: 'Besteld op', value: '10 dec' }, { label: 'Tafel', value: '12' }]" />
                </template>
            </STTableRowTitle>`,
    }),
};

/** A quiet text below the value, beside the first line of the description. */
export const ValueWithNote: Story = {
    args: { value: '€ 40', note: '€ 20 betaald' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRowTitle v-bind="args">
                <template #description><STFactLine :facts="[{ value: 'Inschrijving voor Kapoenen' }, { value: '12 sep 2026' }]" /></template>
            </STTableRowTitle>`,
    }),
};

export const OneTag: Story = {
    args: { suffix: '8 jaar' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRowTitle v-bind="args">
                <template #description><STFactLine :facts="[{ value: 'Kapoenen' }]" /></template>
                <template #right><STTag icon="warning" variant="warning" label="Nog € 40" /></template>
            </STTableRowTitle>`,
    }),
};

export const SeveralTags: Story = {
    args: { suffix: '#1047' },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STTableRowTitle v-bind="args">
                <template #description><STSecondaryText label="2x Spaghetti · Volwassene" /></template>
                <template #right>
                    <STTag icon="warning" variant="warning" label="Niet betaald" />
                    <STTag icon="truck" label="za 13 mrt, 18:00 - 18:30" />
                    <STTag icon="location" label="Kerkstraat 12, Gent" />
                </template>
            </STTableRowTitle>`,
    }),
};

/** Tags that do not fit next to the full title move below the text together. */
export const SeveralTagsPhone: Story = { ...SeveralTags, globals: phone };

export const ValueWithTag: Story = {
    args: { suffix: '#1047', value: '€ 46' },
    render: OneTag.render,
};

/** The note keeps its distance from a tag beside the title. */
export const ValueWithNoteAndTag: Story = {
    args: { title: 'Inschrijving voor Welpen', value: '€ 60', note: '- € 80 betaald' },
    render: OneTag.render,
};

/** With a value on a phone, a tag is always below the text. */
export const ValueWithTagPhone: Story = { ...ValueWithTag, globals: phone };

export const LongTitle: Story = {
    ...ValueWithTag,
    args: { title: 'Familie Janssens-Verbruggen en Van den Broeck', suffix: '#1045', value: '€ 1.134,50' },
    globals: phone,
};
