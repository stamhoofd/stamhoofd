import { OrderStatus, OrderStatusHelper } from '@stamhoofd/structures';

export const statuses = [OrderStatus.Created, OrderStatus.Prepared, OrderStatus.Collect, OrderStatus.Completed, OrderStatus.Canceled].map((status, index) => ({
    status,
    get name() {
        if (status === OrderStatus.Prepared) {
            return $t('In behandeling');
        }
        if (status === OrderStatus.Collect) {
            return $t('Af te halen');
        }
        return OrderStatusHelper.getName(status);
    },
    iconColor: ({ info: 'blue', success: 'green', error: 'red' } as Record<string, string>)[OrderStatusHelper.getColor(status)] ?? OrderStatusHelper.getColor(status),
    color: OrderStatusHelper.getColor(status),
    icon: ['new', 'clock', 'box', 'success', 'canceled'][index],
}));

export const orders = [
    { name: 'Lotte Peeters', amount: 46_00_00, due: 5_00_00, items: ['2 × Spaghetti bolognaise', '1 × Vegetarische lasagne', '2 × Tiramisu', '1 × Fruitsap', '1 × Water'], note: 'Graag de saus apart verpakken. Mijn dochter komt de bestelling ophalen na de repetitie in de sporthal.', place: 'Afhalen in het ontmoetingscentrum De Zilveren Linden aan de Kerkstraat', time: 'Za 21 mrt · 18.00', status: statuses[0] },
    { name: 'Sam Jacobs', amount: 24_00_00, due: 24_00_00, items: ['2 × Vegetarische lasagne'], time: 'Za 21 mrt · 18.30', place: 'Levering', status: statuses[0] },
    { name: 'Noor Vermeulen', amount: 18_00_00, due: 0, items: ['1 × Spaghetti bolognaise', '1 × Tiramisu'], time: 'Za 21 mrt · 19.00', place: 'Afhalen', status: statuses[1] },
    { name: 'Milan De Smet', amount: 36_00_00, due: 0, items: ['3 × Vegetarische lasagne'], note: 'Ik breng eigen potjes mee.', time: 'Za 21 mrt · 19.30', place: 'Afhalen', status: statuses[2] },
    { name: 'Roos Willems', amount: 12_00_00, due: 0, items: ['1 × Vegetarische lasagne'], time: 'Za 21 mrt · 17.30', place: 'Levering', status: statuses[3] },
    { name: 'Elias Maes', amount: 24_00_00, due: 0, items: ['2 × Vegetarische lasagne'], time: 'Za 21 mrt · 17.00', place: 'Afhalen', status: statuses[4] },
].map((order, index) => ({ ...order, id: String(184 - index) }));

export type PreviewOrder = typeof orders[number];

export const fields = [
    { key: 'id', title: $t('Bestelnummer') },
    { key: 'due', title: $t('Betaalstatus') },
    { key: 'amount', title: $t('Totaal') },
    { key: 'items', title: $t('Artikels') },
    { key: 'note', title: $t('Opmerking') },
    { key: 'status', title: $t('Status') },
    { key: 'time', title: $t('Tijdstip') },
    { key: 'place', title: $t('Methode') },
] as const;

export const automaticFields = fields.filter(field => ['status', 'time', 'place'].includes(field.key));

export type Visibility = Record<typeof fields[number]['key'], boolean>;

export type Settings = {
    layout: 'columns' | 'list';
    group: '' | 'status' | 'place';
    reverse: boolean;
    sort: 'id' | 'amount' | 'name';
    ascending: boolean;
    columns: Visibility;
    list: Visibility;
};

export type PreviewOptions = {
    original?: boolean;
    automatic?: boolean;
    loading?: boolean;
    amountFirst?: boolean;
    newOnly?: boolean;
    grouped?: boolean;
    reverse?: boolean;
    neutral?: boolean;
    counts?: number[];
    data?: PreviewOrder[];
};
