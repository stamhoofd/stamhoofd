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

export const listFields = [
    ...fields.slice(3),
    { key: 'payment', title: $t('Betaalmethode') },
    { key: 'email', title: $t('E-mailadres') },
    { key: 'phone', title: $t('Telefoon') },
    { key: 'date', title: $t('Besteldatum') },
    fields[2],
    { key: 'due', title: $t('Te betalen') },
] as const;

export type Visibility = Record<typeof fields[number]['key'], boolean>;

export type Settings = {
    layout: 'columns' | 'list';
    group: '' | 'status' | 'place' | 'time' | 'payment';
    reverse: boolean;
    sort: 'id' | 'amount' | 'name';
    ascending: boolean;
    columns: Visibility;
    list: Visibility & Record<'payment' | 'email' | 'phone' | 'date', boolean>;
};

export type PreviewOptions = {
    original?: boolean;
    spaghetti?: boolean;
    members?: boolean;
    visible?: Partial<Visibility>;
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

const adult = 'Spaghetti · Volwassene';
const child = 'Spaghetti · Kind';
const vegetarian = 'Spaghetti · Vegetarisch';
const early = 'za 14 dec, 18:00 – 18:30';
const late = 'za 14 dec, 19:30 – 20:00';

const dinner = [
    { name: 'Lotte Peeters', amount: 42, items: ['2× ' + adult, '1× ' + child, '2× Dessertbuffet'], place: 'Afhalen' },
    { name: 'Jan De Smet', amount: 12, due: 12, items: ['1× ' + vegetarian], place: 'Ter plaatse' },
    { name: 'Familie Janssens-Verbruggen', amount: 134, items: ['4× ' + adult, '3× ' + child, '1× ' + vegetarian, '8× Dessertbuffet', '1× Drankkaart'], note: 'We komen met acht personen, graag één lange tafel. Eén van de kinderen heeft een notenallergie.', place: 'Ter plaatse' },
    { name: 'Sofie Maes', amount: 24, items: ['2× ' + adult], place: 'Levering · Kerkstraat 12, 9000 Gent' },
    { name: 'Pieter Vermeulen', amount: 17, due: 5, items: ['1× ' + adult, '1× Dessertbuffet'], place: 'Afhalen' },
    { name: 'An Lambrechts', amount: 40, items: ['2× ' + adult, '2× ' + child], place: 'Afhalen' },
    { name: 'Tom Claes', amount: 22, items: ['1× ' + adult, '1× Drankkaart'], place: 'Ter plaatse' },
    { name: 'Els Wouters', amount: 36, items: ['3× ' + adult], place: 'Afhalen' },
    { name: 'Bram Goossens', amount: 24, items: ['2× ' + adult], place: 'Afhalen' },
];

export const dinnerOrders: PreviewOrder[] = Array.from({ length: 187 }, (_, index) => {
    const row = dinner[index] ?? dinner[5 + index % 4];
    return {
        ...row,
        name: dinner[index]?.name ?? 'Gast ' + (index + 1),
        id: String(1047 - index),
        status: statuses[index < 3 ? 0 : index < 5 ? 1 : index < 183 ? 3 : 4],
        time: [1, 4, 6, 8].includes(index) ? late : early,
        amount: row.amount * 10_000,
        due: (row.due ?? 0) * 10_000,
    };
});

export function paymentMethod(order: PreviewOrder) {
    return order.due ? $t('Ter plaatse') : 'Bancontact';
}

const members = [
    ['Lotte Peeters', 'Kapoenen', 8, 0],
    ['Jan De Smet', 'Welpen', 10, 45],
    ['Sofie Maes', 'Welpen', 9, 0],
    ['Pieter Vermeulen', 'Jongverkenners', 12, 0],
    ['An Lambrechts', 'Jongverkenners', 13, 45],
    ['Tom Claes', 'Verkenners', 15, 0],
    ['Els Wouters', 'Verkenners', 16, 0],
    ['Bram Goossens', 'Jin', 17, 0],
    ['Nina Jacobs', 'Jin', 17, 0],
] as const;

export const memberFields = [
    { key: 'place', title: $t('Afdeling') },
    { key: 'time', title: $t('Leeftijd') },
    { key: 'amount', title: $t('Saldo') },
] as const;

export const memberRows: PreviewOrder[] = Array.from({ length: 142 }, (_, index) => {
    const [name, section, age, balance] = members[index % members.length];
    return {
        items: [],
        due: 0,
        status: statuses[0],
        id: String(index + 1),
        name: index < members.length ? name : 'Lid ' + (index + 1),
        note: undefined,
        amount: balance * 10_000,
        place: section,
        time: age + ' ' + $t('jaar'),
    };
});
