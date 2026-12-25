import type { ListRow } from '@stamhoofd/components/tables/classes/ListRow.ts';
import type { Invoice } from '@stamhoofd/structures';

const defaults = ['number', 'invoicedAt', 'totalWithVAT'];

export const invoiceListRow: ListRow<Invoice> = {
    getTitle: ({ customer }) => (customer.company ? customer.company.name : customer.name) || $t('%CL'),
    isDefaultField: column => defaults.includes(column.id),
    getContent: (_, fields) => ({
        suffix: fields.text('number'),
        facts: [fields.text('invoicedAt')],
        value: fields.text('totalWithVAT'),
    }),
};
