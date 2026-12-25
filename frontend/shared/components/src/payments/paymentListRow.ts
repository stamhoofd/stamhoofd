import { getPaymentMethodThumbnail, getPaymentStatusStyle } from '#payments/paymentIcons.ts';
import type { ListRow } from '#tables/classes/ListRow';
import type { PaymentGeneral } from '@stamhoofd/structures';
import { PaymentMethodHelper, PaymentStatus, PaymentStatusHelper, PaymentType, PaymentTypeHelper } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

const defaults = ['description', 'createdAt', 'price', 'status', 'type'];

export const paymentListRow: ListRow<PaymentGeneral> = {
    getTitle: payment => payment.customer?.dynamicName || $t('%kP'),
    titleFields: ['customer', 'customer.name', 'customer.company.name'],
    thumbnail: {
        field: 'method',
        get(payment) {
            const thumbnail = getPaymentMethodThumbnail(payment);
            return { ...thumbnail, label: thumbnail.src && PaymentMethodHelper.getNameCapitalized(payment.method) };
        },
    },
    // The table of transfers has only one method, and needs the message to recognize a payment
    isDefaultField: column => defaults.includes(column.id) || (column.enabled && ['method', 'transferDescription'].includes(column.id)),
    getContent(payment, fields) {
        const hasStatusPill = fields.has('status') && payment.status !== PaymentStatus.Succeeded;
        const type = fields.has('type') && payment.type !== PaymentType.Payment ? Formatter.capitalizeFirstLetter(PaymentTypeHelper.getName(payment.type)) : '';
        const paidAt = fields.text('paidAt');
        return {
            suffix: fields.has('price') ? Formatter.price(payment.price) : '',
            facts: [
                fields.text('createdAt'),
                payment.paidAt && paidAt ? $t('Betaald {date}', { date: Formatter.dateShort(payment.paidAt) }) : (hasStatusPill ? '' : paidAt),
                hasStatusPill ? type : '',
                fields.has('hasInvoice') && payment.invoiceId ? $t('%1JO') : '',
                getPaymentMethodThumbnail(payment).src ? '' : fields.text('method'),
                fields.has('description') ? getDescription(payment) : '',
            ],
            pills: hasStatusPill ? [getStatusPill(payment.status)] : (type ? [getTypePill(payment.type, type)] : []),
        };
    },
};

function getDescription(payment: PaymentGeneral): string {
    const [first = '', ...others] = payment.getShortDescriptions();
    return others.length ? first + ' ' + $t('+ {count} andere', { count: others.length.toString() }) : first;
}

function getStatusPill(status: PaymentStatus) {
    const { icon, color } = getPaymentStatusStyle(status);
    return { label: PaymentStatusHelper.getNameCapitalized(status), icon, variant: color };
}

function getTypePill(type: PaymentType, label: string) {
    return { label, icon: PaymentTypeHelper.getIcon(type), variant: type === PaymentType.Reallocation ? 'secondary' as const : 'error' as const };
}
