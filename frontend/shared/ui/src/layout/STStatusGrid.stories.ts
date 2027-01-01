import STThumbnail from '#typography/STThumbnail.vue';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STStatusGrid from './STStatusGrid.vue';

type Row = { id: string; title: string; description?: string };
type Column = { id: string; title: string; description?: string; tooltip: string };

const names = [['Amira', 'Benali'], ['Bram', 'Willems'], ['Charlotte', 'Maes'], ['Daan', 'Verhoeven'], ['Elise', 'Goossens'], ['Femke', 'Claes']];
const createRows = (count: number): Row[] => Array.from({ length: count }, (_, index) => {
    const [title, description] = names[index % names.length];
    return { id: index.toString(), title, description };
});
const createColumns = (count: number): Column[] => Array.from({ length: count }, (_, index) => ({
    id: index.toString(),
    title: (28 - (index * 7) % 28).toString(),
    description: ['dec', 'nov', 'okt', 'sep'][Math.floor(index / 4) % 4],
    tooltip: `Repetitie ${count - index}`,
}));

const statuses = [
    { icon: 'success', variant: 'success', label: 'Aanwezig' },
    { icon: 'success', variant: 'success', label: 'Aanwezig' },
    { icon: 'success', variant: 'success', label: 'Aanwezig' },
    { icon: 'declined', variant: 'gray', label: 'Verontschuldigd' },
    { icon: 'canceled', variant: 'error', label: 'Afwezig' },
    null,
] as const;
const getStatus = (row: Row, column: Column) => statuses[(Number(row.id) * 5 + Number(column.id) * 7) % 11 % statuses.length];

const meta = {
    title: 'Layout/STStatusGrid',
    component: STStatusGrid as any,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Toont één status per rij en kolom, zoals wie wanneer aanwezig was. De namen en de titels van de kolommen blijven staan tijdens het scrollen. De naamkolom is zo breed als de langste naam, tot een maximum. Hover over een status of kolom, of tik erop, om te zien waarover het gaat. Met `isSelectable` op een kolom kan je een status aanklikken, bijvoorbeeld om een menu te tonen (`select`). Met `rowsSelectable` zijn ook de namen aanklikbaar (`selectRow`). Laad meer kolommen bij `reachEnd`. Geef het raster een hoogte, bijvoorbeeld in een STView met `fill`: enkel wat in beeld is wordt getekend.',
            },
        },
    },
    args: { rows: createRows(6), columns: createColumns(12), getStatus, rowsLabel: 'Naam' },
    render: (args: any) => ({
        components: { STStatusGrid, STThumbnail },
        setup: () => ({ args }),
        template: `
            <STStatusGrid v-bind="args" style="height: 400px">
                <template #left="{ row }">
                    <STThumbnail :initials="row.title[0] + row.description[0]" radius="circle" size="large" style="--block-width: 28px" />
                </template>
            </STStatusGrid>`,
    }),
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
/** Scrolls in both directions. */
export const Large: Story = { args: { rows: createRows(200), columns: createColumns(300) } };
export const Selectable: Story = { args: { rowsSelectable: true, columns: createColumns(12).map(column => ({ ...column, isSelectable: true })) } };
export const LoadingMore: Story = { args: { loading: true } };
export const LongNames: Story = { args: { rows: [{ id: '0', title: 'Marie-Christine', description: 'Van den Broecke-Vandenbussche-De Wilde' }, ...createRows(6).slice(1)] } };
export const Phone: Story = { globals: { viewport: { value: 'phone' } } };
