import type { ListRow, ListRowFields, ListRowPill } from '#tables/classes/ListRow';
import { getOpenAmountPill } from '#tables/openAmountPill';
import type { GenericBalance, Group, PlatformMember, PlatformRegistration } from '@stamhoofd/structures';
import { MembershipStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

export const memberListRow: ListRow<PlatformMember> = {
    getTitle: getMemberName,
    isDefaultField: column => ['category', 'memberCachedBalance.amountOpen'].includes(column.id)
        || (column.enabled && !['lastRegisteredAt', 'createdAt'].includes(column.id)),
    getContent(member, fields) {
        const balance = fields.has('memberCachedBalance.amountOpen') ? getBalance(member.member.balances) : undefined;
        const { pill, trial } = getStatus(fields, 'membership');
        return {
            suffix: fields.has('age') ? getAge(member) : '',
            facts: [
                getGroupNames(fields.value<Group[]>('category') ?? []),
                fields.text('groupPrice'),
                ...fields.startingWith('optionMenu-'),
                fields.text('responsibilities'),
                fields.text('organization'),
                trial,
                balance?.pending ?? '',
            ],
            pills: [pill, balance?.pill],
        };
    },
};

export const registrationListRow: ListRow<PlatformRegistration> = {
    getTitle: registration => getMemberName(registration.member),
    isDefaultField: column => ['member.age', 'registrationCachedBalance.toPay'].includes(column.id)
        || (column.enabled && !['member.organization', 'group.defaultAgeGroup'].includes(column.id)),
    getContent({ member, balances }, fields) {
        const balance = fields.has('registrationCachedBalance.toPay') ? getBalance(balances) : undefined;
        const { pill, trial } = getStatus(fields, 'member.membership');
        return {
            suffix: fields.has('member.age') ? getAge(member) : '',
            facts: [
                fields.text('group.name'),
                fields.text('groupPrice'),
                ...fields.startingWith('optionMenu-'),
                fields.text('member.responsibilities'),
                fields.text('organization.name'),
                trial,
                balance?.pending ?? '',
            ],
            note: fields.text('registeredAt'),
            pills: [pill, balance?.pill],
        };
    },
};

function getMemberName({ member }: PlatformMember): string {
    return member.name.trim() || $t('%1PM');
}

function getAge({ member }: PlatformMember): string {
    const { age } = member.details;
    return age === null ? '' : Formatter.integer(age) + ' ' + $t('%Hp');
}

/** A member can be in many groups. The first two keep the row low. */
function getGroupNames(groups: Group[]): string {
    const names = groups.slice(0, 2).map(group => group.settings.name.toString()).join(', ');
    const others = groups.length - 2;
    return others > 0 ? names + ' ' + $t('+ {count} andere', { count: others.toString() }) : names;
}

/** An amount that is being paid needs no action, so it is not in the pill. */
function getBalance(balances: GenericBalance[]): { pill?: ListRowPill; pending: string } {
    const open = balances.reduce((sum, balance) => sum + balance.amountOpen, 0);
    const pending = balances.reduce((sum, balance) => sum + balance.amountPending, 0);
    return {
        pill: getOpenAmountPill(open),
        pending: pending === 0 ? '' : $t('%gj', { price: Formatter.price(pending) }),
    };
}

type Membership = { status: MembershipStatus; hasFutureMembership: boolean };

/** At most one pill: a membership that is not active, or else the trial. */
function getStatus<Row>(fields: ListRowFields<Row>, membershipField: string): { pill?: ListRowPill; trial: string } {
    const trialUntil = fields.value<Date>('trialUntil');
    const trial = trialUntil ? $t('Proef tot {date}', { date: Formatter.dateShort(trialUntil) }) : '';
    const membership = fields.value<Membership>(membershipField);
    const style = membership && getMembershipStyle(membership);
    if (!style || (trial && membership.status === MembershipStatus.Trial)) {
        return { pill: trial ? { label: trial, icon: 'trial', variant: 'secondary' } : undefined, trial: '' };
    }
    return { pill: { label: fields.text(membershipField), ...style }, trial };
}

function getMembershipStyle({ status, hasFutureMembership }: Membership): Pick<ListRowPill, 'icon' | 'variant'> | undefined {
    switch (status) {
        case MembershipStatus.Active: return;
        case MembershipStatus.Trial: return { icon: 'trial', variant: 'secondary' };
        case MembershipStatus.Temporary: return { icon: 'clock', variant: 'secondary' };
        case MembershipStatus.Expiring: return { icon: 'clock', variant: 'warning' };
        case MembershipStatus.Inactive: return { icon: 'canceled', variant: hasFutureMembership ? 'warning' : 'error' };
    }
}
