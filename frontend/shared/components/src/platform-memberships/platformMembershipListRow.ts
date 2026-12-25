import type { ListRow } from '#tables/classes/ListRow';
import { getListPeriod } from '#tables/getListPeriod';
import type { PlatformMembership } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

const defaults = ['membershipTypeId', 'organization.name', 'startDate', 'endDate', 'balanceItem.createdAt', 'trialUntil'];

export const platformMembershipListRow: ListRow<PlatformMembership> = {
    getTitle: ({ member }) => member.name.trim() || $t('%1PM'),
    isDefaultField: column => defaults.includes(column.id),
    getContent(membership, fields) {
        const trialUntil = fields.has('trialUntil') ? membership.trialUntil : null;
        const trialDate = trialUntil ? Formatter.dateShort(trialUntil) : '';
        const isTrial = !!trialUntil && trialUntil > new Date();
        // A membership is only charged after its trial. The balance item itself is hidden without access to financial data.
        const isNotCharged = fields.has('balanceItem.createdAt') && !membership.balanceItemId && !isTrial;
        return {
            facts: [
                fields.text('membershipTypeId'),
                getListPeriod(membership, fields),
                trialDate && !isTrial ? $t('%16u', { date: trialDate }) : '',
                fields.text('organization.name'),
            ],
            pills: [
                isTrial ? { label: $t('%g8', { date: trialDate }), icon: 'trial', variant: 'secondary' } : undefined,
                isNotCharged ? { label: $t('%1OR'), icon: 'clock' } : undefined,
            ],
        };
    },
};
