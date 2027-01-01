import { PatchableArray, type PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { GroupFactory, Member, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import {
    MemberDetails,
    MemberWithRegistrationsBlob,
    Permissions,
    ResourcePermissions,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { SessionService } from '../../src/services/SessionService.js';
import { startPair } from './pair.js';

test('only the creating group admin can edit an unregistered member on the other API', async () => {
    TestUtils.setEnvironment('userMode', 'platform');
    const organization = await new OrganizationFactory({}).create();
    const group = await new GroupFactory({ organization }).create();
    const write = ResourcePermissions.create({ level: PermissionLevel.Write });
    const permissions = Permissions.create({
        level: PermissionLevel.None,
        resources: new Map([[PermissionsResourceType.Groups, new Map([[group.id, write]])]]),
    });
    const [creator, other] = await new UserFactory({ organization, permissions }).createMultiple(2);
    const token = await SessionService.createSession(creator);
    const otherToken = await SessionService.createSession(other);
    const { a, b } = await startPair();
    const request = (body: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob>) =>
        Request.buildJson('PATCH', '/organization/members', organization.getApiHost(), body);

    const member = MemberWithRegistrationsBlob.create({
        details: MemberDetails.create({ firstName: 'Jane', lastName: 'Doe' }),
    });
    const put: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob> = new PatchableArray();
    put.addPut(member);
    expect(await a.request(request(put), token)).toMatchObject({
        status: 200,
        body: { members: [{ id: member.id }] },
    });

    const edit: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob> = new PatchableArray();
    edit.addPatch(
        MemberWithRegistrationsBlob.patch({
            id: member.id,
            details: MemberDetails.patch({ firstName: 'Janet' }),
        }),
    );
    expect(await b.request(request(edit), otherToken)).toMatchObject({ status: 404 });
    expect(await b.request(request(edit), token)).toMatchObject({ status: 200 });
    expect((await Member.getByID(member.id))?.details.firstName).toBe('Janet');
}, 30_000);
