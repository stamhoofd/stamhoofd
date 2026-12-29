import type { ListRow } from '@stamhoofd/components/tables/classes/ListRow.ts';
import type { UitpasRegistration } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { UitpasRegistrationStatus } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { DataValidator } from '@stamhoofd/utility';

export const uitpasRegistrationListRow: ListRow<UitpasRegistration> = {
    getTitle: registration => DataValidator.formatUitpasNumber(registration.uitpasNumber),
    isDefaultField: column => column.enabled,
    getContent(registration, fields) {
        const status = fields.text('status');
        return {
            facts: [
                fields.text('label'),
                fields.text('customerName'),
                registration.status === UitpasRegistrationStatus.NotLinked ? status : '',
            ],
            value: fields.text('reducedPrice'),
            note: fields.text('orderedAt'),
            pills: registration.isFailed && status ? [{ label: status, icon: 'warning', variant: 'warning' }] : [],
        };
    },
};
