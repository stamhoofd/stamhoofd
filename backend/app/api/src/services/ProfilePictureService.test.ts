import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, User } from '@stamhoofd/models';
import {
    AuditLog,
    Image,
    Member,
    MemberFactory,
    OrganizationFactory,
    User as UserModel,
    UserFactory,
} from '@stamhoofd/models';
import {
    BooleanStatus,
    File,
    Image as ImageStruct,
    MemberDetails,
    MemberWithRegistrationsBlob,
    NewUser,
    Organization as OrganizationStruct,
    OrganizationPrivateMetaData,
    Permissions,
    Resolution,
    ResolutionFit,
    ResolutionRequest,
    User as UserStruct,
    UserPermissions,
    Version,
} from '@stamhoofd/structures';
import {
    getProfilePictureResolutions,
    profilePictureFeatureFlag,
} from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { ProfilePictureConsent } from '@stamhoofd/structures/members/ProfilePictureConsent.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { FileStorageMocker } from '../../tests/helpers/FileStorageMocker.js';
import { testServer } from '../../tests/helpers/TestServer.js';
import { CreateAdminEndpoint } from '../endpoints/auth/CreateAdminEndpoint.js';
import { GetUserEndpoint as GetOtherUserEndpoint } from '../endpoints/auth/GetOtherUserEndpoint.js';
import { GetUserEndpoint } from '../endpoints/auth/GetUserEndpoint.js';
import { PatchUserEndpoint } from '../endpoints/auth/PatchUserEndpoint.js';
import { RedeemImpersonationEndpoint } from '../endpoints/auth/RedeemImpersonationEndpoint.js';
import { StartImpersonationEndpoint } from '../endpoints/auth/StartImpersonationEndpoint.js';
import { GetUserMembersEndpoint } from '../endpoints/global/registration/GetUserMembersEndpoint.js';
import { PatchUserMembersEndpoint } from '../endpoints/global/registration/PatchUserMembersEndpoint.js';
import { PatchOrganizationMembersEndpoint } from '../endpoints/global/members/PatchOrganizationMembersEndpoint.js';
import { PatchOrganizationEndpoint } from '../endpoints/organization/dashboard/organization/PatchOrganizationEndpoint.js';
import { MemberUserSyncer } from '../helpers/MemberUserSyncer.js';
import { SessionService } from './SessionService.js';
import { UploadedFileService } from './UploadedFileService.js';

// Every resolution keeps its size: vectors can be enlarged
const photo = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="red"/></svg>',
);

describe('ProfilePictureService', () => {
    const storage = new FileStorageMocker();
    beforeEach(() => storage.start());
    afterEach(() => storage.stop());

    async function upload(
        user: User,
        isPrivate = true,
        resolutions = getProfilePictureResolutions(),
    ) {
        const image = await Image.create(
            photo,
            'image/svg+xml',
            resolutions,
            isPrivate,
            user,
            null,
        );
        for (const file of [image.source, ...image.resolutions.map((r) => r.file)]) {
            await UploadedFileService.register(file, {
                organizationId: null,
                userId: user.id,
                isPrivate,
            });
        }
        return ImageStruct.create({
            id: image.id,
            source: image.source,
            resolutions: image.resolutions,
        });
    }
    async function org(flag = true) {
        const organization = await new OrganizationFactory({}).create();
        if (flag) {
            organization.privateMeta.featureFlags = [profilePictureFeatureFlag];
            await organization.save();
        }
        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        return { organization, admin };
    }
    async function call(
        endpoint: any,
        method: any,
        path: string,
        organization: Organization,
        user: User,
        body?: any,
    ) {
        const token = await SessionService.createSession(user);
        const r = Request.buildJson(method, `/v${Version}${path}`, organization.getApiHost(), body);
        r.headers.authorization = 'Bearer ' + token.accessToken;
        return (await testServer.test(endpoint, r)) as any;
    }
    function patchMember(id: string, details: AutoEncoderPatchType<MemberDetails>) {
        const members: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob> =
            new PatchableArray();
        members.addPatch(MemberWithRegistrationsBlob.patch({ id, details }));
        return members;
    }
    function memberPatch(id: string, profilePicture: ImageStruct | null) {
        return patchMember(id, MemberDetails.patch({ profilePicture }));
    }
    const adminPatch = (o: Organization, u: User, id: string, p: ImageStruct | null) =>
        call(
            new PatchOrganizationMembersEndpoint(),
            'PATCH',
            '/organization/members',
            o,
            u,
            memberPatch(id, p),
        );
    const userPatch = (o: Organization, u: User, target: User, p: ImageStruct | null) =>
        call(
            new PatchUserEndpoint(),
            'PATCH',
            '/user/' + target.id,
            o,
            u,
            NewUser.patch({ id: target.id, profilePicture: p }),
        );
    async function linked(organization: Organization, picture: ImageStruct | null = null) {
        const user = await new UserFactory({ organization }).create();
        const member = await new MemberFactory({
            organization,
            details: MemberDetails.create({
                firstName: 'Lotte',
                lastName: 'Peeters',
                email: user.email,
            }),
            generateData: false,
        } as any).create();
        user.profilePicture = picture;
        await user.save();
        await MemberUserSyncer.onChangeMember(member);
        return { user: (await UserModel.getByID(user.id))!, member };
    }
    const pic = async (m: Member) =>
        (await Member.getByID(m.id))!.details.profilePicture?.id ?? null;
    // What the user sees
    const eff = async (o: Organization, u: User) =>
        (await call(new GetUserEndpoint(), 'GET', '/user', o, (await UserModel.getByID(u.id))!))
            .body.profilePicture?.id ?? null;
    const upic = async (u: User) => (await UserModel.getByID(u.id))!.profilePicture?.id ?? null;

    test('admin sets and removes, synced to the equal account, signed and not in other structures', async () => {
        const { organization, admin } = await org();
        const { user, member } = await linked(organization);
        expect(user.memberId).toBe(member.id);
        const image = await upload(admin);
        const response = await adminPatch(organization, admin, member.id, image);
        const struct = response.body.members[0];
        expect(struct.details.profilePicture.resolutions[0].file.signedUrl).toBeTruthy();
        expect(struct.users.every((u: any) => u.profilePicture === null)).toBe(true);
        expect([await pic(member), await upic(user), await eff(organization, user)]).toEqual([
            image.id,
            null,
            image.id,
        ]);
        const logs = await AuditLog.select().where('objectId', member.id).fetch();
        expect(JSON.stringify(logs.map((l) => l.patchList))).not.toContain('http');
        await adminPatch(organization, admin, member.id, null);
        expect([await pic(member), await eff(organization, user)]).toEqual([null, null]);
    });

    test('refuses pictures of others, public, forged and oversized', async () => {
        const { organization, admin } = await org();
        const { member } = await linked(organization);
        const other = await new UserFactory({ organization }).create();
        await expect(
            adminPatch(organization, admin, member.id, await upload(other)),
        ).rejects.toThrow('Invalid profile picture');
        await expect(
            adminPatch(organization, admin, member.id, await upload(admin, false)),
        ).rejects.toThrow('Invalid profile picture');
        const evil = new File({
            id: 'x',
            server: 'https://evil.example',
            path: 'track.png',
            size: 1,
        });
        await expect(
            adminPatch(
                organization,
                admin,
                member.id,
                ImageStruct.create({
                    source: evil,
                    resolutions: [new Resolution({ file: evil, width: 10, height: 10 })],
                }),
            ),
        ).rejects.toThrow('Invalid profile picture');
        // The id of an own upload with other files: our own files are stored
        const own = await upload(admin);
        await adminPatch(
            organization,
            admin,
            member.id,
            ImageStruct.create({
                id: own.id,
                source: evil,
                resolutions: [new Resolution({ file: evil, width: 10, height: 10 })],
            }),
        );
        const stored = (await Member.getByID(member.id))!.details.profilePicture!;
        expect(JSON.stringify(stored)).not.toContain('evil');
        await adminPatch(
            organization,
            admin,
            member.id,
            ImageStruct.create({ id: own.id, source: evil, resolutions: [] }),
        );
        expect(
            JSON.stringify((await Member.getByID(member.id))!.details.profilePicture),
        ).not.toContain('evil');
    });

    test('an admin that adds an email address does not get the picture of that account', async () => {
        const { organization, admin } = await org();
        const owner = await new UserFactory({ organization }).create();
        const image = await upload(owner);
        const { user, member } = await linked(organization, image);
        expect(user.memberId).toBe(member.id);
        expect([await pic(member), await upic(user)]).toEqual([null, image.id]);
        const r = await adminPatch(organization, admin, member.id, null);
        expect(JSON.stringify(r.body)).not.toContain(image.id);
        expect(await upic(user)).toBe(image.id);
        // The user edits the member
        await call(
            new PatchUserMembersEndpoint(),
            'PATCH',
            '/members',
            organization,
            user,
            patchMember(member.id, MemberDetails.patch({ phone: '+32 470 12 34 56' })),
        );
        expect(await pic(member)).toBe(image.id);
    });

    test('the account sets and removes, synced to the member, only by its owner', async () => {
        const { organization, admin } = await org();
        const { user, member } = await linked(organization);
        const image = await upload(user);
        const r = await userPatch(organization, user, user, image);
        expect(r.body.profilePicture.resolutions[0].file.signedUrl).toBeTruthy();
        expect([await pic(member), await upic(user)]).toEqual([image.id, image.id]);
        await expect(userPatch(organization, admin, user, null)).rejects.toThrow();
        await expect(userPatch(organization, user, user, await upload(admin))).rejects.toThrow(
            'Invalid profile picture',
        );
        await userPatch(organization, user, user, null);
        expect([await pic(member), await upic(user)]).toEqual([null, null]);
    });

    test('a parent never keeps the picture of the member, also when it changes in the same save', async () => {
        const { organization, admin } = await org();
        const { user, member } = await linked(organization);
        await adminPatch(organization, admin, member.id, await upload(admin));
        expect(await eff(organization, user)).not.toBeNull();
        await call(
            new PatchOrganizationMembersEndpoint(),
            'PATCH',
            '/organization/members',
            organization,
            admin,
            patchMember(
                member.id,
                MemberDetails.patch({
                    profilePicture: await upload(admin),
                    email: null,
                    unverifiedEmails: [user.email] as any,
                }),
            ),
        );
        expect((await UserModel.getByID(user.id))!.memberId).toBeNull();
        expect([await upic(user), await eff(organization, user)]).toEqual([null, null]);
        expect(await pic(member)).not.toBeNull();
    });

    test('the picture of an account is never returned to others', async () => {
        const { organization, admin } = await org();
        const owner = await new UserFactory({ organization }).create();
        const image = await upload(owner);
        owner.profilePicture = image;
        await owner.save();
        const permissions = UserPermissions.create({
            organizationPermissions: new Map([
                [organization.id, Permissions.create({ level: PermissionLevel.Read })],
            ]),
        });
        const created = await call(
            new CreateAdminEndpoint(),
            'POST',
            '/user',
            organization,
            admin,
            UserStruct.create({ email: owner.email, permissions }),
        );
        const other = await call(
            new GetOtherUserEndpoint(),
            'GET',
            '/user/' + owner.id,
            organization,
            admin,
        );
        const patched = await call(
            new PatchUserEndpoint(),
            'PATCH',
            '/user/' + owner.id,
            organization,
            admin,
            NewUser.patch({ id: owner.id }),
        );
        for (const response of [created, other, patched]) {
            expect(response.body.id).toBe(owner.id);
            expect(JSON.stringify(response.body)).not.toContain(image.id);
        }
        expect(await eff(organization, owner)).toBe(image.id);
    });

    test('a family with one email address: a sibling does not get the picture', async () => {
        const { organization } = await org();
        const { user, member } = await linked(organization);
        const image = await upload(user);
        await userPatch(organization, user, user, image);
        expect(await pic(member)).toBe(image.id);
        const sibling = MemberWithRegistrationsBlob.create({
            details: MemberDetails.create({
                firstName: 'Wout',
                lastName: 'Peeters',
                email: user.email,
            }),
        });
        const members: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob> =
            new PatchableArray();
        members.addPut(sibling);
        // The last created member gets the account, with a precision of a second
        await new Promise((resolve) => setTimeout(resolve, 1100));
        await call(
            new PatchUserMembersEndpoint(),
            'PATCH',
            '/members',
            organization,
            user,
            members,
        );
        expect((await UserModel.getByID(user.id))!.memberId).toBe(sibling.id);
        expect([
            await pic(member),
            (await Member.getByID(sibling.id))!.details.profilePicture,
        ]).toEqual([image.id, null]);
    });

    describe('Other members see a picture', () => {
        const agree = (picture: ImageStruct, value = true) =>
            ProfilePictureConsent.create({ pictureId: picture.id, value });

        async function impersonate(organization: Organization, admin: User, user: User) {
            const { body } = await call(
                new StartImpersonationEndpoint(),
                'POST',
                '/impersonation',
                organization,
                admin,
                { userId: user.id },
            );
            const response = await call(
                new RedeemImpersonationEndpoint(),
                'POST',
                '/impersonation/token',
                organization,
                admin,
                { ticket: body.ticket },
            );
            return response.body as { accessToken: string };
        }

        async function initFamily() {
            const { organization, admin } = await org();
            const { user, member } = await linked(organization);
            const patch = async (
                token: string,
                endpoint: PatchUserMembersEndpoint | PatchOrganizationMembersEndpoint,
                path: string,
                details: AutoEncoderPatchType<MemberDetails>,
            ) => {
                const r = Request.buildJson(
                    'PATCH',
                    `/v${Version}${path}`,
                    organization.getApiHost(),
                    patchMember(member.id, details),
                );
                r.headers.authorization = 'Bearer ' + token;
                await testServer.test(endpoint as any, r);
                const saved = (await Member.getByID(member.id))!.details;
                return [saved.showInAttendances?.value ?? null, saved.pictureConsent];
            };
            const tokens = {
                family: await SessionService.createSession(user),
                admin: await SessionService.createSession(admin),
                impersonator: await impersonate(organization, admin, user),
            };
            const familyEndpoint = new PatchUserMembersEndpoint();
            return {
                organization,
                admin,
                user,
                asFamily: async (details: AutoEncoderPatchType<MemberDetails>) =>
                    await patch(tokens.family.accessToken, familyEndpoint, '/members', details),
                asImpersonator: async (details: AutoEncoderPatchType<MemberDetails>) =>
                    await patch(
                        tokens.impersonator.accessToken,
                        familyEndpoint,
                        '/members',
                        details,
                    ),
                asAdmin: async (details: AutoEncoderPatchType<MemberDetails>) =>
                    await patch(
                        tokens.admin.accessToken,
                        new PatchOrganizationMembersEndpoint(),
                        '/organization/members',
                        details,
                    ),
            };
        }
        const show = (value: boolean) => ({ showInAttendances: BooleanStatus.create({ value }) });

        test('only after the family agreed to that picture', async () => {
            const { admin, user, asFamily, asAdmin } = await initFamily();
            const own = await upload(user);
            // Choosing a picture says nothing about who can see it
            expect(await asFamily(MemberDetails.patch({ profilePicture: own }))).toEqual([
                null,
                null,
            ]);
            expect(await asFamily(MemberDetails.patch(show(true)))).toEqual([true, null]);
            expect(
                await asFamily(MemberDetails.patch({ profilePictureConsent: agree(own) })),
            ).toEqual([true, true]);
            // From then on it does
            const next = await upload(user);
            expect(await asFamily(MemberDetails.patch({ profilePicture: next }))).toEqual([
                true,
                true,
            ]);

            const replaced = await upload(admin);
            expect(
                await asAdmin(
                    MemberDetails.patch({
                        profilePicture: replaced,
                        profilePictureConsent: agree(replaced),
                    }),
                ),
            ).toEqual([true, null]);
            // Another change does not count as an agreement
            expect(await asFamily(MemberDetails.patch({ nickname: 'Otter' }))).toEqual([
                true,
                null,
            ]);
            // Neither does an answer about the previous picture
            expect(
                await asFamily(MemberDetails.patch({ profilePictureConsent: agree(own) })),
            ).toEqual([true, null]);
            expect(
                await asFamily(MemberDetails.patch({ profilePictureConsent: agree(replaced) })),
            ).toEqual([true, true]);
            expect(await asAdmin(MemberDetails.patch({ nickname: 'Bever' }))).toEqual([true, true]);
        });

        test('not when the family turns it off and replaces the picture together', async () => {
            const { user, asFamily } = await initFamily();
            const first = await upload(user);
            await asFamily(MemberDetails.patch({ ...show(true), profilePicture: first }));
            expect(
                await asFamily(
                    MemberDetails.patch({
                        profilePicture: await upload(user),
                        profilePictureConsent: agree(first, false),
                    }),
                ),
            ).toEqual([true, false]);
        });

        test('creating a member never contains a choice, also not for the existing member it is merged into', async () => {
            const { organization, admin } = await org();
            const birthDay = new Date(2010, 0, 1);
            const existing = await new MemberFactory({
                organization,
                details: MemberDetails.create({
                    firstName: 'Lotte',
                    lastName: 'Peeters',
                    birthDay,
                }),
                generateData: false,
            } as any).create();
            existing.details.showInAttendances = BooleanStatus.create({
                value: false,
                date: new Date(2020, 0, 1),
            });
            await existing.save();
            const put = async (endpoint: any, path: string, firstName: string) => {
                const picture = await upload(admin);
                const members: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob> =
                    new PatchableArray();
                const details = MemberDetails.create({
                    firstName,
                    lastName: 'Peeters',
                    birthDay,
                    profilePicture: picture,
                    profilePictureConsent: agree(picture),
                    ...show(true),
                });
                members.addPut(MemberWithRegistrationsBlob.create({ details }));
                await call(endpoint, 'PATCH', path, organization, admin, members);
                const saved = (
                    await Member.select().where('organizationId', organization.id).fetch()
                ).filter((m) => m.details.firstName === firstName);
                return saved.map(({ id, details }) => [
                    id === existing.id,
                    details.profilePicture?.id === picture.id,
                    details.showInAttendances?.value ?? null,
                    details.pictureConsent,
                ]);
            };

            const portal = new PatchUserMembersEndpoint();
            expect(await put(portal, '/members', 'Lotte')).toEqual([[true, true, false, null]]);
            expect(await put(portal, '/members', 'Mats')).toEqual([[false, true, null, null]]);
            const dashboard = new PatchOrganizationMembersEndpoint();
            expect(await put(dashboard, '/organization/members', 'Wout')).toEqual([
                [false, true, null, null],
            ]);
        });

        test('not when the family chose to only show the name, also for their next picture', async () => {
            const { admin, user, organization, asFamily, asAdmin } = await initFamily();
            const picture = await upload(admin);
            await asAdmin(MemberDetails.patch({ profilePicture: picture }));
            expect(
                await asFamily(
                    MemberDetails.patch({
                        ...show(true),
                        profilePictureConsent: agree(picture, false),
                    }),
                ),
            ).toEqual([true, false]);
            expect(
                await asFamily(MemberDetails.patch({ profilePicture: await upload(user) })),
            ).toEqual([true, false]);

            await userPatch(organization, user, user, await upload(user));
            expect(await asFamily(MemberDetails.patch({}))).toEqual([true, false]);
        });

        test('an administrator can only make a member anonymous, also while impersonating', async () => {
            const { admin, asFamily, asAdmin, asImpersonator } = await initFamily();
            const picture = await upload(admin);
            const everything = () =>
                MemberDetails.patch({ ...show(true), profilePictureConsent: agree(picture) });
            await asAdmin(MemberDetails.patch({ profilePicture: picture }));

            expect(await asAdmin(everything())).toEqual([null, null]);
            expect(await asImpersonator(everything())).toEqual([null, null]);
            expect(await asFamily(everything())).toEqual([true, true]);
            expect(await asAdmin(MemberDetails.patch(show(false)))).toEqual([false, true]);
            expect(await asAdmin(everything())).toEqual([false, true]);
            expect(await asImpersonator(everything())).toEqual([false, true]);
        });
    });

    test('a removed picture does not come back', async () => {
        const { organization, admin } = await org();
        const { user, member } = await linked(organization);
        await userPatch(organization, user, user, await upload(user));
        // Replaced by an administrator, and then removed
        await adminPatch(organization, admin, member.id, await upload(admin));
        await adminPatch(organization, admin, member.id, null);
        await call(
            new PatchUserMembersEndpoint(),
            'PATCH',
            '/members',
            organization,
            user,
            patchMember(member.id, MemberDetails.patch({ phone: '+32 470 12 34 56' })),
        );
        expect([await pic(member), await eff(organization, user)]).toEqual([null, null]);
    });

    test('an organization administrator cannot turn on the feature', async () => {
        const { organization, admin } = await org(false);
        const patch = OrganizationStruct.patch({
            id: organization.id,
            privateMeta: OrganizationPrivateMetaData.patch({}),
        });
        (patch.privateMeta as any).featureFlags.addPut(profilePictureFeatureFlag);
        await expect(
            call(
                new PatchOrganizationEndpoint(),
                'PATCH',
                '/organization',
                organization,
                admin,
                patch,
            ),
        ).rejects.toThrow('Only Stamhoofd staff');
    });

    test('hidden and refused when the feature is off, removing still works', async () => {
        const { organization, admin } = await org(false);
        const { user, member } = await linked(organization);
        const image = await upload(admin);
        await expect(adminPatch(organization, admin, member.id, image)).rejects.toThrow(
            'not enabled',
        );
        const m = (await Member.getByID(member.id))!;
        m.details.profilePicture = image;
        await m.save();
        const list = await call(
            new GetUserMembersEndpoint(),
            'GET',
            '/user/members',
            organization,
            user,
        );
        expect(JSON.stringify(list.body)).not.toContain(image.id);
        await adminPatch(organization, admin, member.id, null);
        expect(await pic(member)).toBeNull();
    });

    describe('merging with an existing member', () => {
        const birthDay = new Date(2015, 4, 12);

        async function setup() {
            const { organization } = await org();
            const { user, member } = await linked(organization);
            const old = await upload(user);
            await userPatch(organization, user, user, old);
            const existing = await new MemberFactory({
                organization,
                details: MemberDetails.create({
                    firstName: 'Lotte',
                    lastName: 'Peeters',
                    birthDay,
                    securityCode: 'ABC-123',
                }),
                generateData: false,
            }).create();
            const next = await upload(user);
            const merge = (securityCode?: string) =>
                call(
                    new PatchUserMembersEndpoint(),
                    'PATCH',
                    '/members',
                    organization,
                    user,
                    patchMember(
                        member.id,
                        MemberDetails.patch({ birthDay, profilePicture: next, securityCode }),
                    ),
                );
            return { user, member, existing, old, next, merge };
        }

        test('a refused merge changes nothing', async () => {
            const { user, member, old, merge } = await setup();

            await expect(merge()).rejects.toMatchObject({ code: 'known_member_missing_rights' });

            expect([await pic(member), await upic(user)]).toEqual([old.id, old.id]);
        });

        test('the replaced picture does not return to the merged member', async () => {
            const { user, existing, next, merge } = await setup();

            await merge('ABC-123');

            expect((await UserModel.getByID(user.id))!.memberId).toBe(existing.id);
            expect([await pic(existing), await upic(user)]).toEqual([next.id, null]);
        });
    });

    test('a picture does not undo another change of the member', async () => {
        const { organization, admin } = await org();
        const { user, member } = await linked(organization);
        const image = await upload(user);
        // An administrator saves the member while the picture is checked
        const getImage = Image.getByID.bind(Image);
        vi.spyOn(Image, 'getByID').mockImplementationOnce(async (id) => {
            await call(
                new PatchOrganizationMembersEndpoint(),
                'PATCH',
                '/organization/members',
                organization,
                admin,
                patchMember(member.id, MemberDetails.patch({ phone: '+32 470 12 34 56' })),
            );
            return await getImage(id);
        });

        await userPatch(organization, user, user, image);

        const saved = (await Member.getByID(member.id))!.details;
        expect([saved.phone, saved.profilePicture?.id]).toEqual(['+32 470 12 34 56', image.id]);
    });

    test('refuses pictures that are not square, too large or in multiple sizes', async () => {
        const { organization, admin } = await org();
        const { member } = await linked(organization);
        for (const resolutions of [
            [ResolutionRequest.create({ width: 200, height: 100, fit: ResolutionFit.Cover })],
            [ResolutionRequest.create({ width: 480, height: 480, fit: ResolutionFit.Cover })],
            [...getProfilePictureResolutions(), ...getProfilePictureResolutions()],
        ]) {
            await expect(
                adminPatch(organization, admin, member.id, await upload(admin, true, resolutions)),
            ).rejects.toThrow('Invalid profile picture');
        }
    });

    test('browsers can keep a picture for a day, also offline', async () => {
        const { organization, admin } = await org();
        const { user, member } = await linked(organization);
        await adminPatch(organization, admin, member.id, await upload(admin));

        const response = await call(new GetUserEndpoint(), 'GET', '/user', organization, user);
        const url = new URL(response.body.profilePicture.resolutions[0].file.signedUrl);
        expect(url.searchParams.get('response-cache-control')).toBe(
            'private, max-age=172800, immutable',
        );
        expect(url.searchParams.get('X-Amz-Expires')).toBe('172800');
    });
});
