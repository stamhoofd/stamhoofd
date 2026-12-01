import { EmailMocker } from '@stamhoofd/email';
import { Request } from '@stamhoofd/node-endpoints';
import type { Token, User } from '@stamhoofd/models';
import {
    AuditLog,
    EmailTemplateFactory,
    MFARecoveryCode,
    MFATOTP,
    Token as TokenModel,
    UserFactory,
    WebauthnCredential,
} from '@stamhoofd/models';
import { AuditLogType, EmailTemplateType, Permissions } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import crypto from 'crypto';

import { MFATestHelper } from '../../../../tests/helpers/MFATestHelper.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { RecoveryCodeHelper } from '../../../helpers/RecoveryCodeHelper.js';
import { SessionService } from '../../../services/SessionService.js';
import { ResetUserTwoFactorEndpoint } from './ResetUserTwoFactorEndpoint.js';

const endpoint = new ResetUserTwoFactorEndpoint();

describe('Endpoint.ResetUserTwoFactorEndpoint', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    const createFullAdmin = async (email?: string) => {
        const admin = await new UserFactory({
            email,
            firstName: 'Ada',
            lastName: 'Beheerder',
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin, { authenticatedAt: new Date() });
        return { admin, token };
    };

    const reset = async (user: User, token: Token) => {
        const request = Request.buildJson('POST', `/admin/users/${user.id}/reset-two-factor`, '');
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(endpoint, request);
    };

    const addPasskey = async (user: User) => {
        const credential = new WebauthnCredential();
        credential.userId = user.id;
        credential.credentialId = 'cred-' + crypto.randomBytes(16).toString('base64url');
        credential.publicKey = crypto.randomBytes(32).toString('base64url');
        credential.counter = 0;
        credential.name = 'Test passkey';
        await credential.save();
    };

    const createUserWithTwoFactor = async (email?: string) => {
        const user = await new UserFactory({ email }).create();
        await MFATestHelper.addConfirmedTOTP(user);
        await addPasskey(user);
        await RecoveryCodeHelper.regenerateForUser(user.id);
        return user;
    };

    test('Removes every two-factor method, the recovery codes and the sessions of the user', async () => {
        const { token } = await createFullAdmin();
        const user = await createUserWithTwoFactor();
        const userToken = await SessionService.createSession(user);

        const response = await reset(user, token);

        expect(response.body.user.id).toBe(user.id);
        expect(response.body.user.hasTwoFactor).toBe(false);

        expect(await MFATOTP.getForUser(user.id)).toHaveLength(0);
        expect(await WebauthnCredential.getForUser(user.id)).toHaveLength(0);
        expect(await MFARecoveryCode.getForUser(user.id)).toHaveLength(0);
        expect(await TokenModel.getByAccessToken(userToken.accessToken)).toBeUndefined();
    });

    test('Writes an audit log with the administrator as the actor', async () => {
        const { admin, token } = await createFullAdmin();
        const user = await createUserWithTwoFactor();

        await reset(user, token);

        const logs = (await AuditLog.select().where('objectId', user.id).fetch()).filter(
            (l) => l.type === AuditLogType.UserTwoFactorReset,
        );
        expect(logs).toHaveLength(1);
        expect(logs[0].userId).toBe(admin.id);
        expect(logs[0].replacements.get('u')?.value).toBe(user.email);
    });

    test('Notifies the user and all the other full platform administrators', async () => {
        await new EmailTemplateFactory({
            type: EmailTemplateType.TwoFactorResetNotification,
            html: '<p>your two-factor was reset</p>',
            text: 'your two-factor was reset',
        }).create();
        await new EmailTemplateFactory({
            type: EmailTemplateType.TwoFactorResetAdminNotification,
            html: '<p>{{adminName}} reset {{accountEmail}}</p>',
            text: '{{adminName}} reset {{accountEmail}}',
        }).create();

        const { token } = await createFullAdmin('acting-admin@reset-2fa.example.com');
        await createFullAdmin('other-admin@reset-2fa.example.com');
        await new UserFactory({
            email: 'limited-admin@reset-2fa.example.com',
            globalPermissions: Permissions.create({ level: PermissionLevel.Read }),
        }).create();
        const user = await createUserWithTwoFactor('locked-out@reset-2fa.example.com');

        await reset(user, token);

        const sent = await vi.waitFor(
            async () => {
                const emails = (await EmailMocker.transactional.getSucceededEmails()).filter((e) =>
                    e.to.includes('@reset-2fa.example.com'),
                );
                expect(emails).toHaveLength(2);
                return emails;
            },
            { timeout: 5000 },
        );

        const userEmail = sent.find((e) => e.to.includes('locked-out@reset-2fa.example.com'));
        expect(userEmail?.html).toContain('your two-factor was reset');

        const adminEmail = sent.find((e) => e.to.includes('other-admin@reset-2fa.example.com'));
        expect(adminEmail?.html).toContain('Ada Beheerder reset locked-out@reset-2fa.example.com');
    });

    test('A full platform administrator whose two-factor is reset only gets the email for the user', async () => {
        await new EmailTemplateFactory({
            type: EmailTemplateType.TwoFactorResetNotification,
            html: '<p>your two-factor was reset</p>',
            text: 'your two-factor was reset',
        }).create();
        await new EmailTemplateFactory({
            type: EmailTemplateType.TwoFactorResetAdminNotification,
            html: '<p>{{adminName}} reset {{accountEmail}}</p>',
            text: '{{adminName}} reset {{accountEmail}}',
        }).create();

        const { token } = await createFullAdmin('acting-admin@reset-admin-2fa.example.com');
        const { admin: target } = await createFullAdmin('target-admin@reset-admin-2fa.example.com');
        await createFullAdmin('third-admin@reset-admin-2fa.example.com');
        await MFATestHelper.addConfirmedTOTP(target);

        await reset(target, token);

        const sent = await vi.waitFor(
            async () => {
                const emails = (await EmailMocker.transactional.getSucceededEmails()).filter((e) =>
                    e.to.includes('@reset-admin-2fa.example.com'),
                );
                expect(emails).toHaveLength(2);
                return emails;
            },
            { timeout: 5000 },
        );

        const targetEmails = sent.filter((e) =>
            e.to.includes('target-admin@reset-admin-2fa.example.com'),
        );
        expect(targetEmails).toHaveLength(1);
        expect(targetEmails[0].html).toContain('your two-factor was reset');
        expect(
            sent.find((e) => e.to.includes('third-admin@reset-admin-2fa.example.com'))?.html,
        ).toContain('Ada Beheerder reset target-admin@reset-admin-2fa.example.com');
    });

    test('A platform admin without full access cannot reset two-factor authentication', async () => {
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Write }),
        }).create();
        const token = await SessionService.createSession(admin, { authenticatedAt: new Date() });
        const user = await createUserWithTwoFactor();

        await expect(reset(user, token)).rejects.toThrow(/permissions/i);
        expect(await MFATOTP.getForUser(user.id)).toHaveLength(1);
    });

    test('Requires a recent authentication', async () => {
        const { admin } = await createFullAdmin();
        const staleToken = await SessionService.createSession(admin);
        const user = await createUserWithTwoFactor();

        await expect(reset(user, staleToken)).rejects.toMatchObject({
            code: 'require_fresh_auth',
        });
        expect(await MFATOTP.getForUser(user.id)).toHaveLength(1);
    });

    test('An administrator cannot reset their own two-factor authentication', async () => {
        const { admin, token } = await createFullAdmin();
        await MFATestHelper.addConfirmedTOTP(admin);

        await expect(reset(admin, token)).rejects.toMatchObject({ code: 'permission_denied' });
        expect(await MFATOTP.getForUser(admin.id)).toHaveLength(1);
    });

    test('Fails for an account that does not exist', async () => {
        const { token } = await createFullAdmin();
        const request = Request.buildJson('POST', '/admin/users/unknown-id/reset-two-factor', '');
        request.headers.authorization = 'Bearer ' + token.accessToken;

        await expect(testServer.test(endpoint, request)).rejects.toMatchObject({
            code: 'not_found',
        });
    });

    test('Fails for an account without two-factor authentication', async () => {
        const { token } = await createFullAdmin();
        const user = await new UserFactory({}).create();

        await expect(reset(user, token)).rejects.toMatchObject({ code: 'no_two_factor' });
    });
});
