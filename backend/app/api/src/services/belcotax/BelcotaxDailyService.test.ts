import { Email, EmailMocker } from '@stamhoofd/email';
import type { Organization } from '@stamhoofd/models';
import { BelcotaxConnection, BelcotaxSubmission, Document } from '@stamhoofd/models';
import { FiscalOrganiserField } from '@stamhoofd/structures';
import { BelcotaxSubmissionStatus } from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { Formatter } from '@stamhoofd/utility';

import type { BelcotaxFodMocker } from '../../../tests/helpers/BelcotaxFodMocker.js';
import {
    belcotaxCompanyNumber,
    connectBelcotax,
    initBelcotaxApi,
    initBelcotaxOrganization,
    initBelcotaxPlatform,
} from '../../../tests/init/initBelcotax.js';
import {
    belcotaxOrganiserAnswers,
    createBelcotaxDocument,
    createBelcotaxTemplate,
    isBelcotaxUpToDate,
} from '../../../tests/init/initBelcotaxTemplate.js';
import { BelcotaxDailyService } from './BelcotaxDailyService.js';
import { BelcotaxSubmissionService } from './BelcotaxSubmissionService.js';
import { BelcotaxMockBulks } from './local/BelcotaxBulkApiMockBulks.js';

const day = 24 * 60 * 60 * 1000;

describe('BelcotaxDailyService', () => {
    let fod: BelcotaxFodMocker;
    let organization: Organization;
    let connection: BelcotaxConnection;

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        // Connections of other tests would be sent too
        await BelcotaxConnection.delete();
        fod = initBelcotaxApi();
        BelcotaxSubmissionService.followUpDelays = [0, 0, 0];
        BelcotaxMockBulks.inProgressPolls = 0;
        const context = await initBelcotaxOrganization();
        organization = context.organization;
        connection = await connect(context, context.company.id, organization.id);
    });

    async function connect(
        context: Parameters<typeof connectBelcotax>[1],
        company: string | { companyNumber: string },
        organizationId: string | null,
    ) {
        await connectBelcotax(fod, context, company);
        const companyNumber =
            typeof company === 'string' ? belcotaxCompanyNumber : company.companyNumber;
        return (await BelcotaxConnection.getFor(organizationId, companyNumber))!;
    }

    async function submissionsOf(c: BelcotaxConnection) {
        return await BelcotaxSubmission.select().where('connectionId', c.id).fetch();
    }

    async function developerMails() {
        return (await EmailMocker.transactional.getSucceededEmails()).filter((e) =>
            e.to.includes(Email.getWebmasterToEmail().email),
        );
    }

    async function expiresSoon(c: BelcotaxConnection) {
        c.validUntil = new Date(Date.now() + day);
        await c.save();
        return c.refreshToken;
    }

    test('pending documents of two templates of a connection go out in one bulk', async () => {
        const first = await createBelcotaxTemplate(organization.id);
        const second = await createBelcotaxTemplate(organization.id);
        const documents = [
            await createBelcotaxDocument(first),
            await createBelcotaxDocument(second, { 'member.firstName': 'Lena' }),
        ];

        await BelcotaxDailyService.run();

        const submissions = await submissionsOf(connection);
        expect(submissions).toHaveLength(1);
        expect(submissions[0].status).toBe(BelcotaxSubmissionStatus.Accepted);
        expect(submissions[0].userId).toBeNull();
        expect(submissions[0].documents.map((d) => d.documentId).sort()).toEqual(
            documents.map((d) => d.id).sort(),
        );
        for (const document of documents) {
            expect(await isBelcotaxUpToDate(document)).toBe(true);
        }

        await BelcotaxDailyService.run();
        expect(await submissionsOf(connection)).toHaveLength(1);
    });

    test('a refused certificate does not hold up the others that night, or the next one', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const good = await createBelcotaxDocument(template);
        const refused = await createBelcotaxDocument(template, { 'member.firstName': 'Geweigerd' });

        await BelcotaxDailyService.run();
        expect(await isBelcotaxUpToDate(good)).toBe(true);
        expect(await isBelcotaxUpToDate(refused)).toBe(false);
        expect(await submissionsOf(connection)).toHaveLength(2);

        await BelcotaxDailyService.run();
        expect(await submissionsOf(connection)).toHaveLength(2);
    });

    test('a refusal that names no certificate is only sent once a night', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template);
        fod.forcedApiResponses.push({
            status: 400,
            body: { type: 'urn:problem-type:belcotax:feedback', issues: [{ title: 'unknown' }] },
        });

        await BelcotaxDailyService.run();
        expect(await submissionsOf(connection)).toHaveLength(1);
    });

    test('deleted templates and templates without automatic changes are sent', async () => {
        const locked = await createBelcotaxTemplate(organization.id);
        const lockedDocument = await createBelcotaxDocument(locked);
        const deleted = await createBelcotaxTemplate(organization.id);
        const deletedDocument = await createBelcotaxDocument(deleted);
        await BelcotaxDailyService.run();
        const [first] = await submissionsOf(connection);
        expect(await isBelcotaxUpToDate(lockedDocument)).toBe(true);
        expect(await isBelcotaxUpToDate(deletedDocument)).toBe(true);

        deleted.deletedAt = new Date();
        await deleted.save();
        const added = await createBelcotaxDocument(locked, { 'member.firstName': 'Lena' });

        await BelcotaxDailyService.run();
        const submissions = await submissionsOf(connection);
        expect(submissions).toHaveLength(2);
        const next = submissions.find((s) => s.id !== first.id)!;
        expect(next.status).toBe(BelcotaxSubmissionStatus.Accepted);
        expect(next.documents.map((d) => [d.documentId, d.hash === null]).sort()).toEqual(
            [
                [deletedDocument.id, true],
                [added.id, false],
            ].sort(),
        );
        expect(await isBelcotaxUpToDate(deletedDocument)).toBeNull();
        expect(await isBelcotaxUpToDate(added)).toBe(true);
        expect(await isBelcotaxUpToDate(lockedDocument)).toBe(true);
    });

    test('a connection without pending documents is not used', async () => {
        const other = await initBelcotaxOrganization();
        const otherConnection = await connect(other, other.company.id, other.organization.id);
        const refreshToken = otherConnection.refreshToken;
        await createBelcotaxDocument(await createBelcotaxTemplate(organization.id));

        await BelcotaxDailyService.run();

        expect(await submissionsOf(connection)).toHaveLength(1);
        expect(await submissionsOf(otherConnection)).toHaveLength(0);
        await otherConnection.refresh();
        expect(otherConnection.refreshToken).toBe(refreshToken);
    });

    test('a connection with an authentication problem is skipped', async () => {
        const document = await createBelcotaxDocument(
            await createBelcotaxTemplate(organization.id),
        );
        connection.refreshToken = null;
        await connection.save();

        await BelcotaxDailyService.run();

        expect(await submissionsOf(connection)).toHaveLength(0);
        expect(await isBelcotaxUpToDate(document)).toBe(false);
    });

    test('tokens are only refreshed for a template that still changes automatically', async () => {
        const changing = await createBelcotaxTemplate(organization.id);
        changing.updatesEnabled = true;
        await changing.save();

        const other = await initBelcotaxOrganization();
        const otherConnection = await connect(other, other.company.id, other.organization.id);
        await createBelcotaxTemplate(other.organization.id);

        // Not close to expiring
        let refreshToken = connection.refreshToken;
        await BelcotaxDailyService.run();
        await connection.refresh();
        expect(connection.refreshToken).toBe(refreshToken);

        refreshToken = await expiresSoon(connection);
        const otherRefreshToken = await expiresSoon(otherConnection);
        await BelcotaxDailyService.run();

        await connection.refresh();
        expect(connection.refreshToken).not.toBe(refreshToken);
        expect(connection.validUntil.getTime()).toBeGreaterThan(Date.now() + 6 * day);

        await otherConnection.refresh();
        expect(otherConnection.refreshToken).toBe(otherRefreshToken);
        expect(otherConnection.validUntil.getTime()).toBeLessThan(Date.now() + 2 * day);

        // Turning off automatic changes stops keeping the connection alive
        changing.updatesEnabled = false;
        await changing.save();
        refreshToken = await expiresSoon(connection);
        await BelcotaxDailyService.run();
        await connection.refresh();
        expect(connection.refreshToken).toBe(refreshToken);
    });

    test.each([true, false])(
        'a connection that is deleted during the night does not stop the others (sending fails: %s)',
        async (fails) => {
            const other = await initBelcotaxOrganization();
            const otherConnection = await connect(other, other.company.id, other.organization.id);
            const changing = await createBelcotaxTemplate(other.organization.id);
            changing.updatesEnabled = true;
            await changing.save();
            const document = await createBelcotaxDocument(changing);
            const refreshToken = await expiresSoon(otherConnection);

            const submit = BelcotaxSubmissionService.submit.bind(BelcotaxSubmissionService);
            const spy = vi
                .spyOn(BelcotaxSubmissionService, 'submit')
                .mockImplementation(async (c, ...args) => {
                    if (c.id !== connection.id) {
                        return await submit(c, ...args);
                    }
                    await (await BelcotaxConnection.getByID(c.id))!.delete();
                    if (fails) {
                        throw new Error('The connection is gone');
                    }
                    return null;
                });
            try {
                await BelcotaxDailyService.run();
            } finally {
                spy.mockRestore();
            }

            expect(await isBelcotaxUpToDate(document)).toBe(true);
            await otherConnection.refresh();
            expect(otherConnection.refreshToken).not.toBe(refreshToken);
        },
    );

    test('a bulk that is still in progress is polled before a new one is sent', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const first = await createBelcotaxDocument(template);
        BelcotaxMockBulks.inProgressPolls = 1;
        const previous = (await BelcotaxSubmissionService.submit(connection, organization.id, {
            followUp: false,
        }))!;
        expect(previous.status).toBe(BelcotaxSubmissionStatus.InProgress);
        BelcotaxMockBulks.inProgressPolls = 0;
        const second = await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });

        await BelcotaxDailyService.run();

        const submissions = await submissionsOf(connection);
        expect(submissions).toHaveLength(2);
        await previous.refresh();
        expect(previous.status).toBe(BelcotaxSubmissionStatus.Accepted);
        const next = submissions.find((s) => s.id !== previous.id)!;
        expect(next.status).toBe(BelcotaxSubmissionStatus.Accepted);
        expect(next.documents.map((d) => d.documentId)).toEqual([second.id]);
        expect(await isBelcotaxUpToDate(first)).toBe(true);
        expect(await isBelcotaxUpToDate(second)).toBe(true);
    });

    test('a bulk that stays in progress blocks a new one until the next night', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template);
        BelcotaxMockBulks.inProgressPolls = 10;
        await BelcotaxSubmissionService.submit(connection, organization.id, { followUp: false });
        BelcotaxMockBulks.inProgressPolls = 0;
        await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });

        await BelcotaxDailyService.run();

        const submissions = await submissionsOf(connection);
        expect(submissions).toHaveLength(1);
        expect(submissions[0].status).toBe(BelcotaxSubmissionStatus.InProgress);
        // Skipped, not refused by the submit
        expect(await developerMails()).toHaveLength(0);
    });

    test('a submission that stopped while sending is failed and sent again', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createBelcotaxDocument(template);
        const unfinished = new BelcotaxSubmission();
        unfinished.connectionId = connection.id;
        unfinished.organizationId = organization.id;
        unfinished.createdAt = new Date(Date.now() - 2 * 60 * 60 * 1000);
        await unfinished.save();

        await BelcotaxDailyService.run();

        await unfinished.refresh();
        expect(unfinished.status).toBe(BelcotaxSubmissionStatus.Failed);
        const submissions = await submissionsOf(connection);
        expect(submissions).toHaveLength(2);
        const next = submissions.find((s) => s.id !== unfinished.id)!;
        expect(next.status).toBe(BelcotaxSubmissionStatus.Accepted);
        expect(await isBelcotaxUpToDate(document)).toBe(true);
    });

    test('the platform sends one bulk for the associations of several organizations', async () => {
        const platform = await initBelcotaxPlatform();
        const platformConnection = await connect(platform, { companyNumber: '0207451227' }, null);
        const withoutCompanyNumber = {
            organiser: { ...belcotaxOrganiserAnswers, [FiscalOrganiserField.CompanyNumber]: '' },
        };
        const other = await initBelcotaxOrganization({ featureFlag: false });
        const documents = [
            await createBelcotaxDocument(
                await createBelcotaxTemplate(organization.id, withoutCompanyNumber),
            ),
            await createBelcotaxDocument(
                await createBelcotaxTemplate(other.organization.id, withoutCompanyNumber),
            ),
        ];

        await BelcotaxDailyService.run();

        const submissions = await submissionsOf(platformConnection);
        expect(submissions).toHaveLength(1);
        expect(submissions[0].organizationId).toBeNull();
        expect(submissions[0].status).toBe(BelcotaxSubmissionStatus.Accepted);
        expect(submissions[0].documents.map((d) => d.documentId)).toEqual(
            expect.arrayContaining(documents.map((d) => d.id)),
        );
        expect(await submissionsOf(connection)).toHaveLength(0);
        for (const document of documents) {
            expect(await isBelcotaxUpToDate(document)).toBe(true);
        }
    });

    test('the problems of a night reach the developers in one mail', async () => {
        const other = await initBelcotaxOrganization();
        const otherConnection = await connect(other, other.company.id, other.organization.id);
        await createBelcotaxDocument(await createBelcotaxTemplate(organization.id));
        await createBelcotaxDocument(await createBelcotaxTemplate(other.organization.id));
        fod.forcedApiResponses.push({ status: 500, body: {} }, { status: 500, body: {} });

        await BelcotaxDailyService.run();

        const submissions = [
            ...(await submissionsOf(connection)),
            ...(await submissionsOf(otherConnection)),
        ];
        expect(submissions.map((s) => s.status)).toEqual([
            BelcotaxSubmissionStatus.Failed,
            BelcotaxSubmissionStatus.Failed,
        ]);

        const mails = await developerMails();
        expect(mails.map((e) => e.subject)).toEqual(['Belcotax nachtelijke run: 2 problemen']);
        const html = mails[0].html!;
        expect(html).toContain('Belcotax: onverwachte HTTP-status 500 op een zending');
        for (const [submission, o] of [
            [submissions[0], organization],
            [submissions[1], other.organization],
        ] as const) {
            expect(html).toContain(submission.id);
            expect(html).toContain(submission.connectionId);
            expect(html).toContain(Formatter.escapeHtml(o.name));
        }
        for (const data of ['Claes', 'Noah', '85.07.30-033.28', '85073003328']) {
            expect(html).not.toContain(data);
        }
    });

    test('a connection that expires during the night is not mailed to the developers', async () => {
        const other = await initBelcotaxOrganization();
        await connect(other, other.company.id, other.organization.id);
        await createBelcotaxDocument(await createBelcotaxTemplate(organization.id));
        await createBelcotaxDocument(await createBelcotaxTemplate(other.organization.id));
        // Refuses the refresh token of the first connection, the other one connects again
        fod.expireRefreshTokens();
        const otherConnection = await connect(other, other.company.id, other.organization.id);
        fod.forcedApiResponses.push({ status: 500, body: {} });

        await BelcotaxDailyService.run();

        await connection.refresh();
        expect(connection.hasAuthProblem).toBe(true);
        expect(await submissionsOf(connection)).toHaveLength(0);
        const [failed] = await submissionsOf(otherConnection);
        expect(failed.status).toBe(BelcotaxSubmissionStatus.Failed);

        const mails = await developerMails();
        expect(mails.map((e) => e.subject)).toEqual(['Belcotax nachtelijke run: 1 probleem']);
        expect(mails[0].html).toContain(failed.id);
        expect(mails[0].html).toContain(otherConnection.id);
        expect(mails[0].html).not.toContain(connection.id);
    });
});
