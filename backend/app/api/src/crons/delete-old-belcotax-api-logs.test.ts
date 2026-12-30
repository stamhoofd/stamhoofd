import {
    BelcotaxApiLog,
    BelcotaxApiLogAction,
    BelcotaxConnection,
    BelcotaxOidcLogin,
    BelcotaxSubmission,
    OrganizationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { deleteOldBelcotaxApiLogs } from './delete-old-belcotax-api-logs.js';

describe('Cron.deleteOldBelcotaxApiLogs', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    async function createLog(createdAt: Date) {
        const log = new BelcotaxApiLog();
        log.action = BelcotaxApiLogAction.TokenRefresh;
        log.url = 'https://fediamapi-a.minfin.be/sso/oauth2/access_token';
        log.success = true;
        log.createdAt = createdAt;
        await log.save();
        return log;
    }

    test('keeps the log for 12 months', async () => {
        const now = new Date(2027, 2, 10, 4, 30);
        const old = await createLog(new Date(2026, 2, 9));
        const recent = await createLog(new Date(2026, 2, 11));

        vi.useFakeTimers({ now, toFake: ['Date'] });
        await deleteOldBelcotaxApiLogs();

        expect(await BelcotaxApiLog.getByID(old.id)).toBeUndefined();
        expect(await BelcotaxApiLog.getByID(recent.id)).toBeDefined();
    });

    async function createLogin(expiresAt: Date) {
        const user = await new UserFactory({}).create();
        const login = new BelcotaxOidcLogin();
        login.state = crypto.randomUUID();
        login.nonce = 'nonce';
        login.codeVerifier = 'verifier';
        login.companyNumber = '0662348959';
        login.userId = user.id;
        login.redirectUri = 'https://' + STAMHOOFD.domains.dashboard;
        login.spaState = 'spa-state-1234567890';
        login.startTicket = crypto.randomUUID();
        login.expiresAt = expiresAt;
        await login.save();
        return login;
    }

    test('deletes logins at FOD that never came back', async () => {
        // Another day than the other test: the cron runs once a day
        const now = new Date(2027, 2, 11, 4, 30);
        const expired = await createLogin(new Date(2027, 2, 11, 4, 0));
        const pending = await createLogin(new Date(2027, 2, 11, 4, 40));

        vi.useFakeTimers({ now, toFake: ['Date'] });
        await deleteOldBelcotaxApiLogs();

        expect(await BelcotaxOidcLogin.getByID(expired.id)).toBeUndefined();
        expect(await BelcotaxOidcLogin.getByID(pending.id)).toBeDefined();
    });

    test('keeps submissions for 12 months', async () => {
        const organization = await new OrganizationFactory({}).create();
        const connection = new BelcotaxConnection();
        connection.organizationId = organization.id;
        connection.companyNumber = '0662348959';
        connection.validUntil = new Date(2027, 2, 20);
        await connection.save();

        async function createSubmission(createdAt: Date) {
            const submission = new BelcotaxSubmission();
            submission.connectionId = connection.id;
            submission.organizationId = organization.id;
            submission.createdAt = createdAt;
            await submission.save();
            return submission;
        }
        const old = await createSubmission(new Date(2026, 2, 11));
        const recent = await createSubmission(new Date(2026, 2, 13));

        // Another day than the other tests: the cron runs once a day
        vi.useFakeTimers({ now: new Date(2027, 2, 12, 4, 30), toFake: ['Date'] });
        await deleteOldBelcotaxApiLogs();

        expect(await BelcotaxSubmission.getByID(old.id)).toBeUndefined();
        expect(await BelcotaxSubmission.getByID(recent.id)).toBeDefined();
    });
});
