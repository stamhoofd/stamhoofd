import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { Group, Organization, Token } from '@stamhoofd/models';
import {
    BalanceItemFactory,
    CachedBalance,
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    RegistrationFactory,
} from '@stamhoofd/models';
import { DatabaseInstance } from '@stamhoofd/node-database';
import type { PaginatedResponse, ReceivableBalance } from '@stamhoofd/structures';
import {
    File,
    Image,
    LimitedFilteredRequest,
    MemberDetails,
    Permissions,
    ReceivableBalanceType,
    Resolution,
    ResourcePermissions,
    Version,
} from '@stamhoofd/structures';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { initAdmin } from '../../../../../tests/init/initAdmin.js';
import { BalanceItemService } from '../../../../services/BalanceItemService.js';
import { GetReceivableBalancesEndpoint } from './GetReceivableBalancesEndpoint.js';

type ResponseBody = PaginatedResponse<ReceivableBalance[], LimitedFilteredRequest>;

describe('Endpoint.GetReceivableBalancesEndpoint', () => {
    const endpoint: Endpoint<any, any, any, ResponseBody> = new GetReceivableBalancesEndpoint();

    async function createImage(isPrivate: boolean) {
        const file = new File({
            id: 'image',
            server: `https://${STAMHOOFD.SPACES_BUCKET}.${STAMHOOFD.SPACES_ENDPOINT}`,
            path: 'image.png',
            size: 100,
            isPrivate,
        });
        await file.sign();
        return Image.create({
            source: file,
            resolutions: [new Resolution({ file, width: 240, height: 240 })],
        });
    }

    async function setup({ hasFeature = true } = {}) {
        const organization = await new OrganizationFactory({}).create();
        if (hasFeature) {
            organization.privateMeta.featureFlags = [profilePictureFeatureFlag];
            await organization.save();
        }
        const group = await new GroupFactory({ organization }).create();
        return { organization, group };
    }

    async function createMember(organization: Organization, group: Group) {
        const details = MemberDetails.create({ firstName: 'Lotte', lastName: 'Van den Bossche' });
        details.profilePicture = await createImage(true);
        const member = await new MemberFactory({ organization, details }).create();
        await new RegistrationFactory({ member, group }).create();
        await new BalanceItemFactory({
            organizationId: organization.id,
            memberId: member.id,
            amount: 1,
            unitPrice: 10_0000,
        }).create();
        await CachedBalance.updateForMembers(organization.id, [member.id]);
        return member;
    }

    /** Someone who only manages the finances, and the members of the given groups. */
    async function createTreasurer(organization: Organization, groups: Group[] = []) {
        const access = ResourcePermissions.create({ level: PermissionLevel.Read });
        const { adminToken } = await initAdmin({
            organization,
            accessRights: [AccessRight.OrganizationFinanceDirector],
            permissions: Permissions.create({
                level: PermissionLevel.None,
                resources: new Map([
                    [PermissionsResourceType.Groups, new Map(groups.map((g) => [g.id, access]))],
                ]),
            }),
        });
        return adminToken;
    }

    async function getBalances(
        organization: Organization,
        token: Token,
        objectType = ReceivableBalanceType.member,
    ) {
        const request = Request.get({
            path: '/receivable-balances',
            host: organization.getApiHost(),
            query: new LimitedFilteredRequest({ filter: { objectType }, limit: 100 }),
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        return (await testServer.test(endpoint, request)).body.results;
    }

    test('gives the signed profile picture of a member to a user with access to the member', async () => {
        const { organization, group } = await setup();
        const member = await createMember(organization, group);
        const token = await createTreasurer(organization, [group]);

        const [{ object }] = await getBalances(organization, token);

        expect(object.id).toBe(member.id);
        expect(object.picture).toMatchObject({ initials: 'LV', color: null });
        expect(object.picture?.image?.resolutions[0].file.signedUrl).toContain('Signature=');
    });

    test('gives only the initials to a user without access to the member', async () => {
        const { organization, group } = await setup();
        await createMember(organization, group);
        const otherGroup = await new GroupFactory({ organization }).create();
        const token = await createTreasurer(organization, [otherGroup]);

        const [{ object }] = await getBalances(organization, token);

        expect(object.picture).toMatchObject({ initials: 'LV', image: null });
        expect(JSON.stringify(object.encode({ version: Version }))).not.toContain('image.png');
    });

    test('gives only the initials while profile pictures are off', async () => {
        const { organization, group } = await setup({ hasFeature: false });
        await createMember(organization, group);
        const token = await createTreasurer(organization, [group]);

        const [{ object }] = await getBalances(organization, token);

        expect(object.picture).toMatchObject({ initials: 'LV', image: null });
    });

    test('gives the logo and color of an organization', async () => {
        const { organization } = await setup({ hasFeature: false });
        const debtor = await new OrganizationFactory({ name: 'Harmonie Sint-Cecilia' }).create();
        debtor.meta.squareLogo = await createImage(false);
        debtor.meta.color = '#a3195b';
        await debtor.save();
        await new BalanceItemFactory({
            organizationId: organization.id,
            payingOrganizationId: debtor.id,
            amount: 1,
            unitPrice: 10_0000,
        }).create();
        await CachedBalance.updateForOrganizations(organization.id, [debtor.id]);
        const token = await createTreasurer(organization);

        const [{ object }] = await getBalances(
            organization,
            token,
            ReceivableBalanceType.organization,
        );

        expect(object.picture).toMatchObject({
            image: { id: debtor.meta.squareLogo.id },
            initials: 'HSC',
            color: '#a3195b',
        });
    });

    test('needs as many queries for 100 members of a group as for one', async () => {
        const { organization, group } = await setup();
        const token = await createTreasurer(organization, [group]);
        const select = vi.spyOn(DatabaseInstance.prototype, 'select');
        async function countQueries() {
            // The new balance items still update the balances in the background
            await BalanceItemService.flushAll();
            select.mockClear();
            const balances = await getBalances(organization, token);
            const queries = select.mock.calls.length;
            expect(balances.every(({ object }) => object.picture?.image)).toBe(true);
            return { rows: balances.length, queries };
        }

        await createMember(organization, group);
        const { queries } = await countQueries();
        for (let i = 1; i < 100; i++) {
            await createMember(organization, group);
        }

        expect(await countQueries()).toEqual({ rows: 100, queries });
    });
});
