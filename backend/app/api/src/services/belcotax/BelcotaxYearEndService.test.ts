import { EmailMocker } from '@stamhoofd/email';
import type { Organization, User } from '@stamhoofd/models';
import { DocumentTemplate, DocumentTemplateFactory, EmailTemplateFactory } from '@stamhoofd/models';
import { DocumentStatus, EmailTemplateType } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';

import { initBelcotaxOrganization } from '../../../tests/init/initBelcotax.js';
import { BelcotaxYearEndService } from './BelcotaxYearEndService.js';

describe('BelcotaxYearEndService', () => {
    let organization: Organization;
    let admin: User;

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        await new EmailTemplateFactory({ type: EmailTemplateType.BelcotaxDraftTemplate }).create();
        const context = await initBelcotaxOrganization();
        organization = context.organization;
        admin = context.admin;
    });

    function createTemplate(
        options: {
            organizationId?: string;
            status?: DocumentStatus;
            year?: number;
            type?: 'fiscal' | 'participation';
            createdAt?: Date;
        } = {},
    ) {
        return new DocumentTemplateFactory({
            organizationId: options.organizationId ?? organization.id,
            groups: [],
            type: options.type ?? 'fiscal',
            year: options.year ?? 2026,
            status: options.status ?? DocumentStatus.Published,
            updatesEnabled: true,
            createdAt: options.createdAt,
        }).create();
    }

    async function reload(template: DocumentTemplate) {
        return (await DocumentTemplate.getByID(template.id))!;
    }

    async function draftMailsTo(user: User) {
        return (await EmailMocker.getSucceededEmails()).filter(
            (e) =>
                e.to.includes(user.email) &&
                e.subject === (EmailTemplateType.BelcotaxDraftTemplate as string),
        );
    }

    test('closes the previous income year from 1 March on', async () => {
        const published = await createTemplate();
        const draft = await createTemplate({ status: DocumentStatus.Draft });

        await BelcotaxYearEndService.run(new Date(2027, 1, 28, 23));
        expect((await reload(published)).updatesEnabled).toBe(true);
        expect((await reload(published)).fiscalYearClosedAt).toBeNull();
        expect(await draftMailsTo(admin)).toHaveLength(0);

        await BelcotaxYearEndService.run(new Date(2027, 2, 1, 3));
        expect((await reload(published)).updatesEnabled).toBe(false);
        expect((await reload(published)).fiscalYearClosedAt).not.toBeNull();
        expect((await reload(draft)).fiscalYearClosedAt).not.toBeNull();

        const mails = await draftMailsTo(admin);
        expect(mails).toHaveLength(1);
        expect(mails[0].html).toContain(`documentTemplateName: ${draft.settings.name}<`);
        expect(mails[0].html).toContain('/documents/' + draft.id + '<');
    });

    test('a night that was missed on 1 March is caught up', async () => {
        const published = await createTemplate();
        await createTemplate({ status: DocumentStatus.Draft });

        await BelcotaxYearEndService.run(new Date(2027, 2, 3, 3));

        expect((await reload(published)).updatesEnabled).toBe(false);
        expect(await draftMailsTo(admin)).toHaveLength(1);
    });

    test('later nights and restarts change nothing again', async () => {
        const published = await createTemplate();
        await createTemplate({ status: DocumentStatus.Draft });
        await BelcotaxYearEndService.run(new Date(2027, 2, 1, 3));

        // Switched on again by an administrator after 1 March
        await DocumentTemplate.update()
            .set('updatesEnabled', true)
            .where('id', published.id)
            .update();

        await BelcotaxYearEndService.run(new Date(2027, 2, 1, 3, 30));
        await BelcotaxYearEndService.run(new Date(2027, 2, 2, 3));
        await BelcotaxYearEndService.run(new Date(2027, 5, 1, 3));

        expect((await reload(published)).updatesEnabled).toBe(true);
        expect(await draftMailsTo(admin)).toHaveLength(1);
    });

    test('leaves other years and other documents alone', async () => {
        const older = await createTemplate({ year: 2025, createdAt: new Date(2026, 0, 1) });
        const olderDraft = await createTemplate({
            year: 2025,
            status: DocumentStatus.Draft,
            createdAt: new Date(2026, 0, 1),
        });
        const participation = await createTemplate({ type: 'participation' });
        const current = await createTemplate({ year: 2027, createdAt: new Date(2027, 0, 1) });

        await BelcotaxYearEndService.run(new Date(2026, 2, 1, 3));
        await BelcotaxYearEndService.run(new Date(2027, 2, 1, 3));

        for (const template of [older, olderDraft, participation, current]) {
            const reloaded = await reload(template);
            expect(reloaded.updatesEnabled).toBe(true);
            expect(reloaded.fiscalYearClosedAt).toBeNull();
        }
        expect(await draftMailsTo(admin)).toHaveLength(0);
    });

    test('leaves a template made after 1 March alone', async () => {
        const late = await createTemplate({ createdAt: new Date(2027, 2, 5) });

        await BelcotaxYearEndService.run(new Date(2027, 2, 6, 3));

        expect((await reload(late)).updatesEnabled).toBe(true);
        expect((await reload(late)).fiscalYearClosedAt).toBeNull();
    });

    test('leaves organizations without the feature flag alone', async () => {
        const other = await initBelcotaxOrganization({ featureFlag: false });
        const published = await createTemplate({ organizationId: other.organization.id });
        await createTemplate({
            organizationId: other.organization.id,
            status: DocumentStatus.Draft,
        });

        await BelcotaxYearEndService.run(new Date(2027, 2, 1, 3));

        expect((await reload(published)).updatesEnabled).toBe(true);
        expect((await reload(published)).fiscalYearClosedAt).toBeNull();
        expect(await draftMailsTo(other.admin)).toHaveLength(0);
    });
});
