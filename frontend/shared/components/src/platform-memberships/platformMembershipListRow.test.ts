import { Column } from '#tables/classes/Column';
import { ListRowFields } from '#tables/classes/ListRow';
import { PlatformMembership, PlatformMembershipMemberDetails, PlatformMembershipOrganizationDetails } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test } from 'vitest';
import { platformMembershipListRow } from './platformMembershipListRow';

const startDate = new Date(Date.UTC(2026, 8, 1, 10));
const endDate = new Date(Date.UTC(2027, 7, 31, 10));
const day = 24 * 60 * 60 * 1000;
const tomorrow = new Date(Date.now() + day);
const yesterday = new Date(Date.now() - day);

function getContent({ charged = false, trialUntil = null as Date | null }, visible = ['balanceItem.createdAt', 'trialUntil']) {
    const membership = PlatformMembership.create({
        memberId: '', membershipTypeId: '', organizationId: '', periodId: '', startDate, endDate, trialUntil,
        balanceItemId: charged ? 'balance-item' : null,
        // Like in the API for a user without access to financial data
        balanceItem: null,
        member: PlatformMembershipMemberDetails.create({ firstName: 'Fien', lastName: 'Maes', memberNumber: null }),
        organization: PlatformMembershipOrganizationDetails.create({}),
    });
    const columns = visible.map(id => new Column<PlatformMembership, string>({ id, name: id, getValue: () => '' }));
    const { facts = [], pills = [] } = platformMembershipListRow.getContent(membership, new ListRowFields(membership, columns));
    return { facts: facts.filter(Boolean), pills: pills.filter(pill => !!pill).map(pill => pill.icon) };
}

test.each([
    { name: 'charged', data: { charged: true }, pills: [], facts: 0 },
    { name: 'not charged yet', data: {}, pills: ['clock'], facts: 0 },
    { name: 'a trial, which is not charged yet either', data: { trialUntil: tomorrow }, pills: ['trial'], facts: 0 },
    { name: 'a trial that ended', data: { trialUntil: yesterday, charged: true }, pills: [], facts: 1 },
])('only shows a pill for what is not normal: $name', ({ data, pills, facts }) => {
    const content = getContent(data);
    expect(content.pills).toEqual(pills);
    expect(content.facts).toHaveLength(facts);
    expect(getContent(data, [])).toEqual({ facts: [], pills: [] });
});

test('shows the start and end as one period, or only the one that is visible', () => {
    expect(getContent({ charged: true }, ['startDate', 'endDate']).facts).toEqual([Formatter.dateRangeShort(startDate, endDate)]);
    expect(getContent({ charged: true }, ['startDate']).facts).toEqual([expect.stringContaining(Formatter.dateShort(startDate))]);
    expect(getContent({ charged: true }, ['endDate']).facts).toEqual([expect.stringContaining(Formatter.dateShort(endDate))]);
});
