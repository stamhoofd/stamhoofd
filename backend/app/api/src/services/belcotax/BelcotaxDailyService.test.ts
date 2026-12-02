import type { Organization } from '@stamhoofd/models';
import { BelcotaxConnection, BelcotaxSubmission, Document } from '@stamhoofd/models';
import { FiscalOrganiserField } from '@stamhoofd/structures';
import { BelcotaxSubmissionStatus } from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
import { TestUtils } from '@stamhoofd/test-utils';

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
} from '../../../tests/init/initBelcotaxTemplate.js';
import { BelcotaxDailyService } from './BelcotaxDailyService.js';
import { BelcotaxDocumentStateService } from './BelcotaxDocumentStateService.js';
import { BelcotaxSubmissionService } from './BelcotaxSubmissionService.js';
import { BelcotaxMockBulks } from './local/BelcotaxBulkApiMockBulks.js';

const day = 24 * 60 * 60 * 1000;

describe('BelcotaxDailyService', () => {
    let fod: BelcotaxFodMocker;
    let organization: Organization;
    let connection: BelcotaxConnection;

    beforeAll(() => {
        BelcotaxDocumentStateService.listen();
    });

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

    async function isUpToDate(document: Document) {
        return (await Document.getByID(document.id))!.isBelcotaxUpToDate;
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
            expect(await isUpToDate(document)).toBe(true);
        }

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
        expect(await isUpToDate(lockedDocument)).toBe(true);
        expect(await isUpToDate(deletedDocument)).toBe(true);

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
        expect(await isUpToDate(deletedDocument)).toBeNull();
        expect(await isUpToDate(added)).toBe(true);
        expect(await isUpToDate(lockedDocument)).toBe(true);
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
        const errors = vi.spyOn(console, 'error');

        await BelcotaxDailyService.run();

        expect(await submissionsOf(connection)).toHaveLength(0);
        expect(await isUpToDate(document)).toBe(false);
        expect(errors).not.toHaveBeenCalled();
        errors.mockRestore();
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
        expect(await isUpToDate(first)).toBe(true);
        expect(await isUpToDate(second)).toBe(true);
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
            expect(await isUpToDate(document)).toBe(true);
        }
    });
});
