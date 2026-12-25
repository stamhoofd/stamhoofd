import type { ListRow } from '#tables/classes/ListRow';
import { MemberDetails, type RegistrationInvitation } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

export const registrationInvitationListRow: ListRow<RegistrationInvitation> = {
    getTitle: ({ member }) => member.name.trim() || $t('%1PM'),
    isDefaultField: () => true,
    getContent({ member: { firstName, lastName, birthDay }, createdAt }, fields) {
        const age = MemberDetails.create({ firstName, lastName, birthDay }).age;
        return {
            facts: fields.has('birthDay') && birthDay && age !== null ? [Formatter.dateShort(birthDay), Formatter.integer(age) + ' ' + $t('%Hp')] : [],
            note: fields.has('createdAt') ? $t('Uitgenodigd {date}', { date: Formatter.dateShort(createdAt) }) : '',
        };
    },
};
