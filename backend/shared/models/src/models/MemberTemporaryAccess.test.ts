import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { MemberFactory } from '../factories/MemberFactory.js';
import { UserFactory } from '../factories/UserFactory.js';
import { MemberTemporaryAccess } from './MemberTemporaryAccess.js';

test('concurrent renewals keep one grant with the latest expiry', async () => {
    const user = await new UserFactory({}).create();
    const member = await new MemberFactory({}).create();
    const early = new Date(Date.now() + 60_000);
    const late = new Date(early.getTime() + 60_000);
    await Promise.all(
        [early, late, early].map((expiry) =>
            MemberTemporaryAccess.grant(user.id, member.id, PermissionLevel.Write, expiry),
        ),
    );
    const grants = await MemberTemporaryAccess.getActiveForUser(user.id);
    expect(grants).toHaveLength(1);
    expect(grants[0]).toBeInstanceOf(MemberTemporaryAccess);
    expect(grants[0]).toMatchObject({
        memberId: member.id,
        level: PermissionLevel.Write,
        validUntil: late,
    });
});

test('expired grants are excluded before cleanup and removed without deleting active levels', async () => {
    const user = await new UserFactory({}).create();
    const member = await new MemberFactory({}).create();
    await MemberTemporaryAccess.grant(user.id, member.id, PermissionLevel.Full, new Date());
    await MemberTemporaryAccess.grant(
        user.id,
        member.id,
        PermissionLevel.Read,
        new Date(Date.now() + 60_000),
    );

    const active = await MemberTemporaryAccess.getActiveForUser(user.id);
    expect(active.map((grant) => grant.level)).toEqual([PermissionLevel.Read]);
    await MemberTemporaryAccess.deleteExpired();
    const remaining = await MemberTemporaryAccess.select().where('userId', user.id).fetch();
    expect(remaining.map((grant) => grant.id)).toEqual([active[0].id]);
});
