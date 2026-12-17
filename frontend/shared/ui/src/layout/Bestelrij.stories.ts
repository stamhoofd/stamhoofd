import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { expect, within } from 'storybook/test';
import STDetail from '#typography/STDetail.vue';
import STTag from '#typography/STTag.vue';
import STListItem from './STListItem.vue';
import STSummary from './STSummary.vue';

const examples = [
    {
        name: 'Lotte Peeters',
        number: '#1047',
        total: '€ 46,00',
        warning: 'Nog € 5,00',
        lines: '2× Spaghetti · Volwassene\n1× Spaghetti · Kind\n2× Dessertbuffet\n+ 2 andere artikels',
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
        lines: '1× Spaghetti · Vegetarisch',
        status: { icon: 'clock', variant: 'warning', label: 'In behandeling' },
        time: 'za 14 dec, 19:30 – 20:00',
        method: 'Ter plaatse',
    },
    {
        name: 'Familie Janssens-Verbruggen',
        number: '#1045',
        total: '€ 134,00',
        lines: '4× Spaghetti · Volwassene\n3× Spaghetti · Kind\n1× Spaghetti · Vegetarisch',
        note: 'We komen met acht personen, graag één lange tafel. Eén van de kinderen heeft een notenallergie.',
        status: { icon: 'success', variant: 'success', label: 'Voltooid' },
        time: 'za 14 dec, 18:00 – 18:30',
        method: 'Ter plaatse',
    },
] as const;

const fields = ['Nummer', 'Betaalstatus', 'Totaal', 'Artikels', 'Opmerking', 'Status', 'Tijdstip', 'Methode', 'Betaalmethode'];

const meta = {
    title: 'Layout/Bestelrij',
    parameters: { layout: 'fullscreen' },
    args: { gegevens: fields },
    argTypes: { gegevens: { control: 'check', options: fields } },
    render: args => ({
        components: { STListItem, STSummary, STDetail, STTag },
        setup: () => ({
            examples,
            visible: (field: string) => args.gegevens.includes(field),
        }),
        template: `
            <STListItem v-for="row in examples" :key="row.number">
                <STSummary
                    :title="row.name"
                    :suffix="visible('Nummer') ? row.number : undefined"
                    :value="visible('Totaal') ? row.total : undefined"
                >
                    <template v-if="visible('Betaalstatus') && row.warning" #right>
                        <STDetail icon="warning" variant="warning" :label="row.warning" />
                    </template>
                    <STDetail v-if="visible('Artikels')" :label="row.lines" />
                    <STDetail v-if="visible('Opmerking') && row.note" icon="feedback-line" :label="row.note" />
                    <template v-if="visible('Status') || visible('Tijdstip') || visible('Methode') || (visible('Betaalmethode') && row.payment)" #footer>
                        <STTag v-if="visible('Status')" v-bind="row.status" />
                        <STTag v-if="visible('Tijdstip')" icon="date-time" :label="row.time" />
                        <STTag v-if="visible('Methode')" icon="location" :label="row.method" />
                        <STTag v-if="visible('Betaalmethode') && row.payment" icon="card" :label="row.payment" />
                    </template>
                </STSummary>
            </STListItem>
        `,
    }),
} satisfies Meta<{ gegevens: string[] }>;

export default meta;
type Story = StoryObj<typeof meta>;

async function checkFirstRow(canvasElement: HTMLElement, compact: boolean) {
    const row = within(within(canvasElement).getAllByRole('article')[0]!);
    const example = examples[0];
    await expect(row.getByText(example.name)).toBeVisible();
    await expect(row.getByText(example.number)).toBeVisible();
    await expect(row.getByText(example.warning)).toBeVisible();
    await expect(row.getByText(example.total)).toBeVisible();
    await expect(row.getByText(/2 andere artikels/)).toBeVisible();
    await expect(row.getByText(example.time)).toBeVisible();
    for (const label of [example.note, example.status.label, example.method, example.payment]) {
        if (compact) {
            await expect(row.queryByText(label)).not.toBeInTheDocument();
        }
        else {
            await expect(row.getByText(label)).toBeVisible();
        }
    }
}

export const AlleGegevens: Story = {
    play: ({ canvasElement }) => checkFirstRow(canvasElement, false),
};
export const Compact: Story = {
    args: { gegevens: ['Nummer', 'Betaalstatus', 'Totaal', 'Artikels', 'Tijdstip'] },
    play: ({ canvasElement }) => checkFirstRow(canvasElement, true),
};
