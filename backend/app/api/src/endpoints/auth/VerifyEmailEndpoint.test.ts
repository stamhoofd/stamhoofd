import { Request } from '@stamhoofd/node-endpoints';
import { EmailMocker } from '@stamhoofd/email';
import {
    AuditLog,
    EmailTemplateFactory,
    EventFactory,
    Platform,
    EmailVerificationCode,
    Member,
    MemberFactory,
    OrganizationFactory,
    Token,
    User,
    UserFactory,
} from '@stamhoofd/models';
import type { Organization } from '@stamhoofd/models';
import { Attendance } from '@stamhoofd/models/models/Attendance.js';
import { MemberTrust } from '@stamhoofd/models/models/MemberTrust.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    AuditLogType,
    EmailTemplateType,
    LoginProviderType,
    PermissionRole,
    Permissions,
    Token as TokenStruct,
    UserMeta,
} from '@stamhoofd/structures';
import {
    MemberTrustReason,
    MemberTrustStatus,
} from '@stamhoofd/structures/attendance/MemberTrust.js';
import { TestUtils } from '@stamhoofd/test-utils';

import { testServer } from '../../../tests/helpers/TestServer.js';
import { SessionService } from '../../services/SessionService.js';
import { VerifyEmailEndpoint } from './VerifyEmailEndpoint.js';

describe('Endpoint.VerifyEmail', () => {
    const endpoint = new VerifyEmailEndpoint();

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    /**
     * Create a user with permissions for the given organization.
     */
    async function createUserWithPermissions(
        organization: Organization,
        email: string,
        permissions?: Permissions,
    ) {
        return await new UserFactory({
            organization,
            email,
            permissions,
        }).create();
    }

    /**
     * A user that was created for an email address (e.g. of a parent) but never signed in.
     */
    async function createPlaceholderUser(organization: Organization, email: string) {
        return await new UserFactory({
            organization,
            email,
            password: null,
        }).create();
    }

    /**
     * Build a verification code for the given user that will change the user's email to `newEmail`
     * on verification, and run the endpoint with it from a session of that user (changing your own
     * address while signed in), or without a session.
     */
    async function verifyEmail(
        organization: Organization,
        user: User,
        newEmail: string,
        { signedIn = true }: { signedIn?: boolean } = {},
    ) {
        const code = await EmailVerificationCode.createFor(user, newEmail);

        const request = Request.buildJson('POST', '/verify-email', organization.getApiHost(), {
            token: code.token,
            code: code.code,
        });

        if (signedIn) {
            const session = await SessionService.createSession(user);
            request.headers.authorization = 'Bearer ' + session.accessToken;
        }

        return await testServer.test(endpoint, request);
    }

    test('an existing account at the new address is never merged: the change is refused', async () => {
        // The owner of that mailbox may be the one clicking a link someone else requested
        const organization = await new OrganizationFactory({}).create();
        const requester = await createUserWithPermissions(organization, 'requester@example.com');
        const victim = await createUserWithPermissions(
            organization,
            'victim@example.com',
            Permissions.create({
                level: PermissionLevel.Full,
                roles: [PermissionRole.create({ id: 'role-b', name: 'Role B' })],
            }),
        );
        const member = await new MemberFactory({ organization, user: victim }).create();

        await expect(verifyEmail(organization, requester, victim.email)).rejects.toMatchObject({
            code: 'email_in_use',
        });

        const refreshedVictim = await User.getByID(victim.id);
        expect(refreshedVictim).toBeDefined();
        expect(
            refreshedVictim!.permissions!.organizationPermissions.get(organization.id)?.level,
        ).toBe(PermissionLevel.Full);
        expect(
            (await Member.getMembersWithRegistrationForUser(refreshedVictim!)).map((m) => m.id),
        ).toEqual([member.id]);

        const refreshedRequester = await User.getByID(requester.id);
        expect(refreshedRequester!.email).toBe('requester@example.com');
        expect(refreshedRequester!.permissions).toBeNull();
        expect(await Member.getMembersWithRegistrationForUser(refreshedRequester!)).toHaveLength(0);
    });

    test('an account that only signs in through a login provider is not merged either', async () => {
        const organization = await new OrganizationFactory({}).create();
        const requester = await createUserWithPermissions(organization, 'requester@example.com');
        const victim = await createPlaceholderUser(organization, 'victim@example.com');
        victim.meta = victim.meta ?? UserMeta.create({});
        victim.meta.loginProviderIds = new Map([[LoginProviderType.SSO, 'subject-1']]);
        await victim.save();
        expect(victim.hasAccount()).toBe(true);

        await expect(verifyEmail(organization, requester, victim.email)).rejects.toMatchObject({
            code: 'email_in_use',
        });
        expect(await User.getByID(victim.id)).toBeDefined();
    });

    test('a placeholder user at the new address is merged into the kept user', async () => {
        const organization = await new OrganizationFactory({}).create();
        const keptUser = await createUserWithPermissions(
            organization,
            'kept@example.com',
            Permissions.create({
                roles: [PermissionRole.create({ id: 'role-a', name: 'Role A' })],
            }),
        );
        const placeholder = await createPlaceholderUser(organization, 'parent@example.com');
        const member = await new MemberFactory({ organization, user: placeholder }).create();

        const response = await verifyEmail(organization, keptUser, placeholder.email);
        expect(response.status).toBe(200);

        expect(await User.getByID(placeholder.id)).toBeUndefined();

        const refreshed = await User.getByID(keptUser.id);
        expect(refreshed!.email).toBe('parent@example.com');
        expect(
            refreshed!
                .permissions!.organizationPermissions.get(organization.id)
                ?.roles.map((r) => r.id),
        ).toEqual(['role-a']);
        expect(
            (await Member.getMembersWithRegistrationForUser(refreshed!)).map((m) => m.id),
        ).toEqual([member.id]);
    });

    test('reassigns audit logs of the deleted placeholder user to the kept user', async () => {
        const organization = await new OrganizationFactory({}).create();

        const keptUser = await createUserWithPermissions(organization, 'kept@example.com');
        const otherUser = await createPlaceholderUser(organization, 'other@example.com');

        // An audit log performed by the user that will be deleted
        const auditLog = new AuditLog();
        auditLog.type = AuditLogType.Unknown;
        auditLog.userId = otherUser.id;
        auditLog.organizationId = organization.id;
        auditLog.description = 'Performed by the other user';
        await auditLog.save();

        const response = await verifyEmail(organization, keptUser, otherUser.email);
        expect(response.status).toBe(200);

        expect(await User.getByID(otherUser.id)).toBeUndefined();

        // The audit log is now attributed to the kept user
        const refreshedLog = await AuditLog.getByID(auditLog.id);
        expect(refreshedLog).toBeDefined();
        expect(refreshedLog!.userId).toBe(keptUser.id);
    });

    test('keeps who answered, recorded and confirmed members when merging users', async () => {
        const organization = await new OrganizationFactory({}).create();
        const keptUser = await createUserWithPermissions(organization, 'kept@example.com');
        const otherUser = await createPlaceholderUser(organization, 'other@example.com');
        const member = await new MemberFactory({ organization }).create();
        const event = await new EventFactory({ organization }).create();

        const attendance = new Attendance();
        attendance.eventId = event.id;
        attendance.memberId = member.id;
        attendance.answeredBy = otherUser.id;
        attendance.reasonBy = otherUser.id;
        attendance.resultBy = otherUser.id;
        await attendance.save();
        const trust = new MemberTrust();
        trust.organizationId = organization.id;
        trust.memberId = member.id;
        trust.status = MemberTrustStatus.Trusted;
        trust.reason = MemberTrustReason.Admin;
        trust.changedBy = otherUser.id;
        trust.changedAt = new Date();
        await trust.save();

        await verifyEmail(organization, keptUser, otherUser.email);
        expect(await Attendance.getByID(attendance.id)).toMatchObject({
            answeredBy: keptUser.id,
            reasonBy: keptUser.id,
            resultBy: keptUser.id,
        });
        expect((await MemberTrust.getByID(trust.id))!.changedBy).toBe(keptUser.id);
    });

    test('verifies the email and returns a valid token when merging a placeholder user', async () => {
        const organization = await new OrganizationFactory({}).create();

        const keptUser = await createUserWithPermissions(
            organization,
            'kept@example.com',
            Permissions.create({
                roles: [PermissionRole.create({ id: 'role-a', name: 'Role A' })],
            }),
        );
        const otherUser = await createPlaceholderUser(organization, 'other@example.com');

        const response = await verifyEmail(organization, keptUser, otherUser.email);

        expect(response.body).toBeInstanceOf(TokenStruct);
        if (!(response.body instanceof TokenStruct)) {
            throw new Error('Expected TokenStruct');
        }

        // The returned token belongs to the kept user
        const token = await Token.getByAccessToken(response.body.accessToken);
        expect(token).toBeDefined();
        expect(token!.user.id).toBe(keptUser.id);

        const refreshed = await User.getByID(keptUser.id);
        expect(refreshed!.verified).toBe(true);
        expect(refreshed!.email).toBe('other@example.com');
    });

    test('verifying the current address without a session returns a token', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization, verified: false }).create();

        const response = await verifyEmail(organization, user, user.email, { signedIn: false });

        expect(response.body).toBeInstanceOf(TokenStruct);
        const token = await Token.getByAccessToken((response.body as TokenStruct).accessToken);
        expect(token!.user.id).toBe(user.id);
        expect((await User.getByID(user.id))!.verified).toBe(true);
    });

    test('an email change confirmed without a session returns a token', async () => {
        // Opening the link on another device than the one the change was requested from
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization, email: 'owner@example.com' }).create();

        const response = await verifyEmail(organization, user, 'new@example.com', {
            signedIn: false,
        });

        expect(response.body).toBeInstanceOf(TokenStruct);
        expect(
            (await Token.getByAccessToken((response.body as TokenStruct).accessToken))!.user.id,
        ).toBe(user.id);
        expect((await User.getByID(user.id))!.email).toBe('new@example.com');
    });

    describe('the address that is left behind is notified', () => {
        beforeEach(async () => {
            await new EmailTemplateFactory({
                type: EmailTemplateType.EmailChangedNotification,
                html: '<p>at {{organizationName}}: moved to {{newEmail}}, was {{email}}</p>',
                text: 'at {{organizationName}}: moved to {{newEmail}}, was {{email}}',
            }).create();
        });

        test('the old address learns that the account moved away from it', async () => {
            // The link only reaches the new mailbox, so this is the only signal the owner of
            // the old one gets that their account was taken somewhere else.
            const organization = await new OrganizationFactory({
                name: 'Toneelgroep De Maan',
            }).create();
            const user = await new UserFactory({
                organization,
                email: 'owner@example.com',
            }).create();

            await verifyEmail(organization, user, 'moved@example.com');

            const email = await vi.waitFor(
                async () => {
                    const sent = (await EmailMocker.transactional.getSucceededEmails()).filter(
                        (e) => e.to.includes('owner@example.com'),
                    );
                    expect(sent).toHaveLength(1);
                    return sent[0];
                },
                { timeout: 5000 },
            );
            expect(email.html).toContain(
                'at Toneelgroep De Maan: moved to moved@example.com, was owner@example.com',
            );
        });

        test('in platform mode, where the request carries no organization', async () => {
            // Platform accounts have no organization of their own and the verification link is
            // unscoped, so the endpoint sends with organization null: the template is looked up
            // at platform level and the sender falls back to the platform address.
            TestUtils.setEnvironment('userMode', 'platform');
            const user = await new UserFactory({
                email: 'platform.owner@example.com',
            }).create();
            expect(user.organizationId).toBeNull();

            const code = await EmailVerificationCode.createFor(user, 'platform.moved@example.com');
            await testServer.test(
                endpoint,
                Request.buildJson('POST', '/verify-email', STAMHOOFD.domains.api, {
                    token: code.token,
                    code: code.code,
                }),
            );

            const email = await vi.waitFor(
                async () => {
                    const sent = (await EmailMocker.transactional.getSucceededEmails()).filter(
                        (e) => e.to.includes('platform.owner@example.com'),
                    );
                    expect(sent).toHaveLength(1);
                    return sent[0];
                },
                { timeout: 5000 },
            );
            // Without an organization the name of the platform stands in for it, instead of
            // the raw {{organizationName}} token ending up in the email
            const platformName = (await Platform.getSharedPrivateStruct()).config.name;
            expect(platformName).not.toBe('');
            expect(email.html).toContain(
                `at ${platformName}: moved to platform.moved@example.com, was platform.owner@example.com`,
            );
        });

        test('a signup verification of the current address notifies nobody', async () => {
            // Most verifications confirm the address the account already has. Telling those
            // people their address 'has been changed' would alarm every new signup.
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                email: 'signup@example.com',
                verified: false,
            }).create();

            await verifyEmail(organization, user, user.email, { signedIn: false });

            // A real change afterwards gives the background send something to arrive for: once
            // its notification is there, one for the signup would have been there too.
            await verifyEmail(organization, user, 'moved@example.com');

            const notifications = await vi.waitFor(
                async () => {
                    const sent = (await EmailMocker.transactional.getSucceededEmails()).filter(
                        (e) => e.html?.includes('moved to'),
                    );
                    expect(
                        sent.some((e) =>
                            e.html?.includes('moved to moved@example.com, was signup@example.com'),
                        ),
                    ).toBe(true);
                    return sent;
                },
                { timeout: 5000 },
            );
            expect(notifications).toHaveLength(1);
        });
    });

    test('parallel wrong guesses cannot exceed the maximum number of tries', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        const code = await EmailVerificationCode.createFor(user, user.email);

        // Avoid the real code and the '111111' test bypass
        const wrongCode = ['000000', '000001', '000002'].find((c) => c !== code.code)!;

        const guess = (c: string) =>
            testServer.test(
                endpoint,
                Request.buildJson('POST', '/verify-email', organization.getApiHost(), {
                    token: code.token,
                    code: c,
                }),
            );

        const results = await Promise.allSettled(
            Array.from({ length: EmailVerificationCode.MAX_TRIES * 2 }, () => guess(wrongCode)),
        );
        expect(results.every((r) => r.status === 'rejected')).toBe(true);

        const stored = await EmailVerificationCode.getByID(code.id);
        expect(stored!.tries).toBe(EmailVerificationCode.MAX_TRIES);

        await expect(guess(code.code)).rejects.toMatchObject({ code: 'too_many_attempts' });
    });
});
