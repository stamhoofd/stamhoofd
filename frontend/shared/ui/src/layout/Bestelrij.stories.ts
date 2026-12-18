import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { expect, within } from 'storybook/test';
import STSecondaryText from '#typography/STSecondaryText.vue';
import STTag from '#typography/STTag.vue';
import STTableRow from './STTableRow.vue';
import STTableRowFooter from './STTableRowFooter.vue';
import STTableRowTitle from './STTableRowTitle.vue';

const examples = [
    {
        name: 'Lotte Peeters',
        number: '#1047',
        total: '€ 46,00',
        warning: 'Nog € 5,00',
        lines: '2x Spaghetti · Volwassene\n1x Spaghetti · Kind\n2x Dessertbuffet\n+ 2 andere artikels',
        note: 'Graag de saus apart verpakken. Mijn dochter komt de bestelling ophalen na de repetitie in de sporthal.',
        status: { icon: 'new', variant: 'primary', label: 'Nieuw' },
        time: 'za 14 dec, 18:00 – 18:30',
        method: 'Afhalen in het ontmoetingscentrum De Zilveren Linden',
        payment: 'Bancontact',
    },
    {
        name: 'Jan De Smet',
        number: '#1046',
        total: '€ 12,00',
        warning: 'Niet betaald',
        lines: '1x Spaghetti · Vegetarisch',
        status: { icon: 'clock', variant: 'secondary', label: 'In behandeling' },
        time: 'za 14 dec, 19:30 – 20:00',
        method: 'Ter plaatse',
    },
    {
        name: 'Familie Janssens-Verbruggen',
        number: '#1045',
        total: '€ 134,00',
        lines: '4x Spaghetti · Volwassene\n3x Spaghetti · Kind\n1x Spaghetti · Vegetarisch',
        note: 'We komen met acht personen, graag één lange tafel. Eén van de kinderen heeft een notenallergie.',
        status: { icon: 'success', variant: 'success', label: 'Voltooid' },
        time: 'za 14 dec, 18:00 – 18:30',
        method: 'Ter plaatse',
    },
] as const;

const fields = ['Nummer', 'Betaalstatus', 'Totaal', 'Artikels', 'Opmerking', 'Status', 'Tijdstip', 'Methode', 'Betaalmethode'] as const;
type Field = typeof fields[number];

function fieldLabels(example: typeof examples[number]): Record<Field, string | undefined> {
    return {
        Nummer: example.number,
        Betaalstatus: 'warning' in example ? example.warning : undefined,
        Totaal: example.total,
        Artikels: example.lines.replaceAll('\n', ' '),
        Opmerking: 'note' in example ? example.note : undefined,
        Status: example.status.label,
        Tijdstip: example.time,
        Methode: example.method,
        Betaalmethode: 'payment' in example ? example.payment : undefined,
    };
}

const meta = {
    title: 'Layout/Bestelrij',
    parameters: { layout: 'fullscreen' },
    args: { gegevens: [...fields] },
    argTypes: { gegevens: { control: 'check', options: [...fields] } },
    play: async ({ canvasElement, args }) => {
        const rows = within(canvasElement).getAllByRole('article');
        await expect(rows).toHaveLength(3);
        for (const [index, example] of examples.entries()) {
            const article = rows[index]!;
            const row = within(article);
            await expect(row.getByText(example.name)).toBeVisible();
            const labels = fieldLabels(example);
            const count = (...group: Field[]) => group.filter(field => labels[field] && args.gegevens.includes(field)).length;
            const tags = count('Status', 'Tijdstip', 'Methode', 'Betaalmethode');
            const details = count('Artikels', 'Opmerking');
            await expect(article.querySelectorAll('.st-tag')).toHaveLength(tags);
            await expect(article.querySelectorAll('.st-secondary-text')).toHaveLength(details + count('Betaalstatus'));
            await expect(article.querySelector('.st-table-row-footer') !== null).toBe(tags > 0);
            for (const field of fields) {
                const label = labels[field];
                if (label && args.gegevens.includes(field)) {
                    await expect(row.getByText(label)).toBeVisible();
                } else if (label) {
                    await expect(row.queryByText(label)).not.toBeInTheDocument();
                }
            }
        }
        if (args.gegevens.includes('Status')) {
            await expect(rows[1]!.querySelector('.clock')).toHaveAttribute('data-variant', 'secondary');
        }
        if (args.gegevens.includes('Betaalstatus')) {
            for (const article of rows.slice(0, 2)) {
                await expect(article.querySelector('.warning')).toHaveAttribute('data-variant', 'warning');
            }
        }
        await expect(within(rows[2]!).queryByText(/Niet betaald|Nog €/)).not.toBeInTheDocument();
    },
    render: args => ({
        components: { STTableRow, STTableRowTitle, STTableRowFooter, STSecondaryText, STTag },
        setup: () => ({
            examples,
            visible: (field: Field) => args.gegevens.includes(field),
        }),
        template: `
            <STTableRow v-for="row in examples" :key="row.number">
                <STTableRowTitle
                    :title="row.name"
                    :suffix="visible('Nummer') ? row.number : undefined"
                    :value="visible('Totaal') ? row.total : undefined"
                >
                    <template v-if="visible('Betaalstatus') && row.warning" #right>
                        <STSecondaryText icon="warning" variant="warning" :label="row.warning" />
                    </template>
                </STTableRowTitle>
                <STSecondaryText v-if="visible('Artikels')" :label="row.lines" />
                <STSecondaryText v-if="visible('Opmerking') && row.note" icon="feedback-line" :label="row.note" />
                <STTableRowFooter v-if="visible('Status') || visible('Tijdstip') || visible('Methode') || (visible('Betaalmethode') && row.payment)">
                    <STTag v-if="visible('Status')" v-bind="row.status" />
                    <STTag v-if="visible('Tijdstip')" icon="date-time" :label="row.time" />
                    <STTag v-if="visible('Methode')" icon="location" :label="row.method" />
                    <STTag v-if="visible('Betaalmethode') && row.payment" icon="card" :label="row.payment" />
                </STTableRowFooter>
            </STTableRow>
        `,
    }),
} satisfies Meta<{ gegevens: Field[] }>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AlleGegevens: Story = {};
export const Compact: Story = {
    args: { gegevens: ['Nummer', 'Betaalstatus', 'Totaal', 'Artikels', 'Tijdstip'] },
};
export const AlleenNaam: Story = {
    args: { gegevens: [] },
};
