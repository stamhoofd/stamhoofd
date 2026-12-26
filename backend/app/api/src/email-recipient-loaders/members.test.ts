import type { Member, Organization, User } from '@stamhoofd/models';
import {
    Email,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
    PlatformResponsibilityFactory,
    UserFactory,
} from '@stamhoofd/models';
import type { MemberResponsibility, StamhoofdFilter } from '@stamhoofd/structures';
import { LimitedFilteredRequest, Permissions, SortItemDirection } from '@stamhoofd/structures';
import { createResponsibleMembersSubfilter } from '@stamhoofd/structures/email/createResponsibleMembersSubfilter.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { ContextInstance } from '../helpers/Context.js';
import './members.js';

describe('Email recipients with a responsibility in the organizations of the organizations table', () => {
    type ResponsibleMember = { organization: Organization; member: Member };

    let responsibility: MemberResponsibility;
    let admin: User;
    let found: ResponsibleMember;
    /** Only the name of this member matches the search. */
    let other: ResponsibleMember;

    async function createResponsibleMember(
        organizationName: string,
        lastName: string,
    ): Promise<ResponsibleMember> {
        const organization = await new OrganizationFactory({ name: organizationName }).create();
        // Members only have their own email address from the age of 16
        const member = await new MemberFactory({
            firstName: 'Robin',
            lastName,
            minAge: 18,
        }).create();
        await new MemberResponsibilityRecordFactory({
            member,
            responsibility,
            organizationId: organization.id,
        }).create();
        return { organization, member };
    }

    async function getRecipients(search: string | null, filter: StamhoofdFilter | null) {
        const subfilter = createResponsibleMembersSubfilter({
            responsibilityIds: [responsibility.id],
            filter,
            search,
        });
        const loader = Email.recipientLoaders.get(subfilter.type)!;
        const result = await ContextInstance.startForUser(admin, null, () =>
            loader.fetch(
                new LimitedFilteredRequest({
                    filter: subfilter.filter,
                    search: subfilter.search,
                    sort: [{ key: 'id', order: SortItemDirection.ASC }],
                    limit: 100,
                }),
                null,
            ),
        );
        return [...new Set(result.results.map((r) => r.memberId))].sort();
    }

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    beforeAll(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        responsibility = await new PlatformResponsibilityFactory({}).create();
        found = await createResponsibleMember('Scouts Zilverberk', 'Peeters');
        other = await createResponsibleMember('Chiro Lindedal', 'Zilverberk');
        admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
    });

    test('a search finds the organizations, not the members', async () => {
        expect(await getRecipients('Zilverberk', null)).toEqual([found.member.id]);
    });

    test('a search is combined with the filter on the organizations', async () => {
        expect(await getRecipients('Zilverberk', { id: found.organization.id })).toEqual([
            found.member.id,
        ]);
        expect(await getRecipients('Zilverberk', { id: other.organization.id })).toEqual([]);
    });

    test('without a search all organizations of the filter are used', async () => {
        expect(await getRecipients(null, null)).toEqual([found.member.id, other.member.id].sort());
    });
});
