import { EmailMocker } from '@stamhoofd/email';
import type { Organization, User } from '@stamhoofd/models';
import { BelcotaxConnection, DocumentTemplate, EmailTemplateFactory } from '@stamhoofd/models';
import { appToUri, EmailTemplateType, FiscalOrganiserField } from '@stamhoofd/structures';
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
import { BelcotaxMailService } from './BelcotaxMailService.js';
import { BelcotaxSubmissionService } from './BelcotaxSubmissionService.js';
import { BelcotaxMockBulks, BelcotaxMockOutcome } from './local/BelcotaxBulkApiMockBulks.js';

const incomplete = { 'member.nationalRegisterNumber': '18.05.05-123.00' };

describe('BelcotaxMailService', () => {
    let fod: BelcotaxFodMocker;
    let context: Awaited<ReturnType<typeof initBelcotaxOrganization>>;
    let organization: Organization;
    let admin: User;
    let connection: BelcotaxConnection;

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        // Connections and mailed counts of other tests would change what is mailed
        await BelcotaxConnection.delete();
        await DocumentTemplate.update()
            .set('belcotaxMailedConnectionProblemCount', null)
            .where('belcotaxMailedConnectionProblemCount', '!=', null)
            .update();
        // Lists every replacement with its value, so a mail shows what was filled in
        for (const type of [
            EmailTemplateType.BelcotaxIncompleteDocuments,
            EmailTemplateType.BelcotaxConnectionProblem,
        ]) {
            await new EmailTemplateFactory({ type }).create();
        }
        fod = initBelcotaxApi();
        BelcotaxSubmissionService.followUpDelays = [0];
        BelcotaxMockBulks.inProgressPolls = 0;
        context = await initBelcotaxOrganization();
        organization = context.organization;
        admin = context.admin;
        await connectBelcotax(fod, context, context.company.id);
        connection = (await BelcotaxConnection.getFor(organization.id, belcotaxCompanyNumber))!;
    });

    async function mailsTo(user: User, type?: EmailTemplateType) {
        return (await EmailMocker.getSucceededEmails()).filter(
            (e) => e.to.includes(user.email) && (!type || e.subject === (type as string)),
        );
    }

    async function reload(template: DocumentTemplate) {
        return (await DocumentTemplate.getByID(template.id))!;
    }

    async function breakConnection() {
        connection.refreshToken = null;
        await connection.save();
    }

    describe('incomplete certificates', () => {
        test('are mailed when there are more than the last time', async () => {
            const template = await createBelcotaxTemplate(organization.id);
            const first = await createBelcotaxDocument(template, incomplete);

            await BelcotaxMailService.mailProblems();
            let mails = await mailsTo(admin);
            expect(mails).toHaveLength(1);
            expect(mails[0].subject).toBe(EmailTemplateType.BelcotaxIncompleteDocuments);
            expect(mails[0].html).toContain('documentCount: 1<');
            expect(mails[0].html).toContain('documentTemplateName: Kamp 2026<');
            expect(mails[0].html).toContain(
                `documentTemplateUrl: ${organization.getBaseStructure().dashboardUrl}/documents/${template.id}<`,
            );
            expect((await reload(template)).belcotaxMailedProblemCount).toBe(1);

            // The same number
            await BelcotaxMailService.mailProblems();
            expect(await mailsTo(admin)).toHaveLength(1);

            // More
            const second = await createBelcotaxDocument(template, {
                ...incomplete,
                'member.firstName': 'Lena',
            });
            await BelcotaxMailService.mailProblems();
            mails = await mailsTo(admin);
            expect(mails).toHaveLength(2);
            expect(mails[1].html).toContain('documentCount: 2<');
            expect((await reload(template)).belcotaxMailedProblemCount).toBe(2);

            // Fewer: no mail, and one more is not more than what was mailed
            await template.deleteDocument(first);
            await BelcotaxMailService.mailProblems();
            expect(await mailsTo(admin)).toHaveLength(2);
            expect((await reload(template)).belcotaxMailedProblemCount).toBe(2);

            // None left
            await template.deleteDocument(second);
            await BelcotaxMailService.mailProblems();
            expect(await mailsTo(admin)).toHaveLength(2);
            expect((await reload(template)).belcotaxMailedProblemCount).toBeNull();

            // A new one after that is mailed again
            await createBelcotaxDocument(template, { ...incomplete, 'member.firstName': 'Mia' });
            await BelcotaxMailService.mailProblems();
            expect(await mailsTo(admin)).toHaveLength(3);
        });

        test('count every certificate of a template whose contact person is missing', async () => {
            const template = await createBelcotaxTemplate(organization.id, {
                organiser: {
                    ...belcotaxOrganiserAnswers,
                    [FiscalOrganiserField.ContactFirstName]: '',
                    [FiscalOrganiserField.ContactLastName]: '',
                    [FiscalOrganiserField.Email]: '',
                },
            });
            await createBelcotaxDocument(template);
            await createBelcotaxDocument(template, { 'member.firstName': 'Lena' });
            await createBelcotaxDocument(template, { ...incomplete, 'member.firstName': 'Mia' });

            await BelcotaxDailyService.run();

            const mails = await mailsTo(admin);
            expect(mails).toHaveLength(1);
            expect(mails[0].subject).toBe(EmailTemplateType.BelcotaxIncompleteDocuments);
            expect(mails[0].html).toContain('documentCount: 3<');
            expect((await reload(template)).belcotaxMailedProblemCount).toBe(3);

            // Missing answers are not a bug: the developers are not told
            const developerMails = (await EmailMocker.getSucceededEmails()).filter(
                (e) => !e.to.includes(admin.email) && e.html?.includes(template.id),
            );
            expect(developerMails).toHaveLength(0);
        });

        test('are not mailed without the feature flag', async () => {
            const other = await initBelcotaxOrganization({ featureFlag: false });
            const template = await createBelcotaxTemplate(other.organization.id);
            await createBelcotaxDocument(template, incomplete);

            await BelcotaxMailService.mailProblems();

            expect(await mailsTo(other.admin)).toHaveLength(0);
            expect((await reload(template)).belcotaxMailedProblemCount).toBeNull();
        });
    });

    describe('connection problems', () => {
        test('are mailed once per connection, again when more certificates wait', async () => {
            const first = await createBelcotaxTemplate(organization.id);
            const second = await createBelcotaxTemplate(organization.id);
            await createBelcotaxDocument(first);
            await createBelcotaxDocument(second);
            // Incomplete certificates would not be sent anyway
            await createBelcotaxDocument(second, { ...incomplete, 'member.firstName': 'Lena' });
            await breakConnection();

            await BelcotaxMailService.mailProblems();
            let mails = await mailsTo(admin, EmailTemplateType.BelcotaxConnectionProblem);
            expect(mails).toHaveLength(1);
            expect(mails[0].html).toContain('documentCount: 2<');
            expect(mails[0].html).toContain(`organizationName: ${organization.name}<`);
            expect(mails[0].html).toContain(
                `belcotaxSettingsUrl: ${organization.getBaseStructure().dashboardUrl}/instellingen/belcotax<`,
            );

            await BelcotaxMailService.mailProblems();
            mails = await mailsTo(admin, EmailTemplateType.BelcotaxConnectionProblem);
            expect(mails).toHaveLength(1);

            await createBelcotaxDocument(first, { 'member.firstName': 'Mia' });
            await BelcotaxMailService.mailProblems();
            mails = await mailsTo(admin, EmailTemplateType.BelcotaxConnectionProblem);
            expect(mails).toHaveLength(2);
            expect(mails[1].html).toContain('documentCount: 3<');
        });

        test('are cleared when the connection works again', async () => {
            const template = await createBelcotaxTemplate(organization.id);
            await createBelcotaxDocument(template);
            await breakConnection();
            await BelcotaxMailService.mailProblems();
            expect((await reload(template)).belcotaxMailedConnectionProblemCount).toBe(1);

            await connectBelcotax(fod, context, context.company.id);
            await BelcotaxMailService.mailProblems();
            expect((await reload(template)).belcotaxMailedConnectionProblemCount).toBeNull();

            await connection.refresh();
            await breakConnection();
            await BelcotaxMailService.mailProblems();
            const mails = await mailsTo(admin, EmailTemplateType.BelcotaxConnectionProblem);
            expect(mails).toHaveLength(2);
        });

        test('are not mailed while the connection works or nothing waits', async () => {
            const template = await createBelcotaxTemplate(organization.id);
            await createBelcotaxDocument(template);
            await BelcotaxMailService.mailProblems();

            const empty = await initBelcotaxOrganization();
            await connectBelcotax(fod, empty, empty.company.id);
            const emptyConnection = (await BelcotaxConnection.getFor(
                empty.organization.id,
                belcotaxCompanyNumber,
            ))!;
            emptyConnection.refreshToken = null;
            await emptyConnection.save();
            await createBelcotaxTemplate(empty.organization.id);
            await BelcotaxMailService.mailProblems();

            expect(await mailsTo(admin)).toHaveLength(0);
            expect(await mailsTo(empty.admin)).toHaveLength(0);
        });

        test('a missing connection of the organization is mailed to its administrators', async () => {
            const template = await createBelcotaxTemplate(organization.id, {
                organiser: {
                    ...belcotaxOrganiserAnswers,
                    [FiscalOrganiserField.CompanyNumber]: '0207451227',
                },
            });
            await createBelcotaxDocument(template);

            await BelcotaxMailService.mailProblems();

            const mails = await mailsTo(admin);
            expect(mails).toHaveLength(1);
            expect(mails[0].subject).toBe(EmailTemplateType.BelcotaxConnectionProblem);
        });

        test('two spellings of one missing company number are mailed once', async () => {
            // For example a deleted template that still has a cancellation to send, next to its replacement
            for (const companyNumber of ['0207451227', 'BE 0207.451.227']) {
                const template = await createBelcotaxTemplate(organization.id, {
                    organiser: {
                        ...belcotaxOrganiserAnswers,
                        [FiscalOrganiserField.CompanyNumber]: companyNumber,
                    },
                });
                await createBelcotaxDocument(template);
            }

            await BelcotaxMailService.mailProblems();

            expect(await mailsTo(admin, EmailTemplateType.BelcotaxConnectionProblem)).toHaveLength(
                1,
            );
        });

        test('the connection of the platform is mailed to the platform administrators', async () => {
            const platform = await initBelcotaxPlatform();
            const other = await initBelcotaxOrganization({ featureFlag: false });
            const withoutCompanyNumber = {
                organiser: {
                    ...belcotaxOrganiserAnswers,
                    [FiscalOrganiserField.CompanyNumber]: '',
                },
            };
            await createBelcotaxDocument(
                await createBelcotaxTemplate(organization.id, withoutCompanyNumber),
            );
            await createBelcotaxDocument(
                await createBelcotaxTemplate(other.organization.id, withoutCompanyNumber),
            );

            await BelcotaxMailService.mailProblems();

            const mails = await mailsTo(platform.admin);
            expect(mails).toHaveLength(1);
            expect(mails[0].subject).toBe(EmailTemplateType.BelcotaxConnectionProblem);
            expect(mails[0].html).toContain('documentCount: 2<');
            expect(mails[0].html).toContain(
                `belcotaxSettingsUrl: https://${STAMHOOFD.domains.dashboard}/${appToUri('admin')}/instellingen/belcotax<`,
            );
            expect(await mailsTo(admin)).toHaveLength(0);
            expect(await mailsTo(other.admin)).toHaveLength(0);
        });
    });

    test('a bulk that Belcotax rejects is not mailed to the organization', async () => {
        const template = await createBelcotaxTemplate(organization.id);
        await createBelcotaxDocument(template);
        BelcotaxMockBulks.outcome = BelcotaxMockOutcome.BusinessErrors;
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            await BelcotaxDailyService.run();
        } finally {
            errors.mockRestore();
        }

        expect(await mailsTo(admin)).toHaveLength(0);
    });
});
