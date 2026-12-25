import type { ListRow } from '@stamhoofd/components/tables/classes/ListRow.ts';
import type { UserAccount } from '@stamhoofd/structures/users/UserAccount.js';
import { Formatter } from '@stamhoofd/utility';

const defaults = ['email', 'organization', 'lastActiveAt'];

export const userAccountListRow: ListRow<UserAccount> = {
    getTitle: ({ user }) => user.name || user.email,
    isDefaultField: column => defaults.includes(column.id),
    getContent({ user: { name, lastActiveAt } }, fields) {
        const email = fields.text('email');
        const activity = lastActiveAt ? $t('Actief {date}', { date: Formatter.dateShort(lastActiveAt) }) : $t('Nooit actief');
        return {
            facts: [name ? email : '', fields.text('organization')],
            note: fields.has('lastActiveAt') ? activity : '',
        };
    },
};
