import {
    MemberFactory,
    MemberTemporaryAccess,
    OrganizationFactory,
    Platform,
    UserFactory,
} from '@stamhoofd/models';
import { Permissions } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { AdminPermissionChecker } from './AdminPermissionChecker.js';

test('one lookup covers multiple members and each permission level expires independently', async () => {
    const organization = await new OrganizationFactory({}).create();
    const user = await new UserFactory({
        organization,
        permissions: Permissions.create({ level: PermissionLevel.None }),
    }).create();
    const [member, other] = await new MemberFactory({ organization }).createMultiple(2);
    const checker = new AdminPermissionChecker(
        user,
        await Platform.getSharedStruct(),
        organization,
    );
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();
    const select = vi.spyOn(MemberTemporaryAccess, 'getActiveForUser');
    try {
        await MemberTemporaryAccess.grant(
            user.id,
            member.id,
            PermissionLevel.Full,
            new Date(start + 1000),
        );
        await checker.temporarilyGrantMemberAccess(member, PermissionLevel.Read);
        expect(
            await Promise.all([
                checker.canAccessMember(member, PermissionLevel.Write),
                checker.canAccessMember(other, PermissionLevel.Read),
            ]),
        ).toEqual([true, false]);

        vi.setSystemTime(start + 1000);
        expect(await checker.canAccessMember(member, PermissionLevel.Write)).toBe(false);
        expect(await checker.canAccessMember(member, PermissionLevel.Read)).toBe(true);
        await checker.temporarilyGrantMemberAccess(other, PermissionLevel.Write);
        expect(await checker.canAccessMember(other, PermissionLevel.Write)).toBe(true);
        expect(await checker.canAccessMember(other, PermissionLevel.Full)).toBe(false);
        vi.setSystemTime(start + 24 * 60 * 60 * 1000);
        expect(await checker.canAccessMember(member, PermissionLevel.Read)).toBe(false);
        expect(select).toHaveBeenCalledTimes(1);
    } finally {
        select.mockRestore();
        vi.useRealTimers();
    }
});
