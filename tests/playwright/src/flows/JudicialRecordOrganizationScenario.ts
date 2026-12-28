import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { EncryptionKeyTestHelper, STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Group, Member, Organization, User } from '@stamhoofd/models';
import { GroupFactory, JudicialRecord, MemberFactory, MemberResponsibilityRecordFactory, OrganizationFactory, RegistrationFactory, UserFactory } from '@stamhoofd/models';
import { judicialRecordFeatureFlag, JudicialRecordFile, JudicialRecordFileRemovedReason, JudicialRecordReviewDecision, MemberDetails, MemberResponsibility, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';

/** A pdf that is not an extract of the judicial record, so the checks have something to complain about. */
export const PDF = Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<<>>>>endobj
trailer<</Root 1 0 R>>
`);

/** An individual organization with a member that holds a function the organization defined itself. */
export class JudicialRecordOrganizationScenario {
    organization!: Organization;
    admin!: User;
    portalUser!: User;
    member!: Member;
    group!: Group;

    /** With `configured` the feature is on, the function already asks for an extract, and there is a security key to encrypt it for. */
    async seed({ configured }: { configured: boolean }) {
        const runId = `${WorkerData.id}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;

        this.organization = await new OrganizationFactory({
            name: 'Voorbeeldvereniging',
            uri: `judicial-record-own-${runId}`,
            packages: [STPackageBundle.Members],
        }).create();
        await STPackageService.updateOrganizationPackages(this.organization.id);
        await this.organization.refresh();

        // An organization only adds a key after the platform
        await EncryptionKeyTestHelper.createUnlockableKey(null);
        if (configured) {
            await EncryptionKeyTestHelper.createUnlockableKey(this.organization);
        }

        const responsibility = MemberResponsibility.create({
            name: 'Leiding',
            judicialRecordMinimumAge: configured ? 18 : null,
        });
        this.organization.privateMeta.responsibilities = [responsibility];
        this.organization.privateMeta.featureFlags = configured ? [judicialRecordFeatureFlag] : [];
        await this.organization.save();

        this.admin = await new UserFactory({
            email: `judicial-record-admin-${runId}@example.com`,
            organization: this.organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        this.portalUser = await new UserFactory({
            email: `judicial-record-member-${runId}@example.com`,
            organization: this.organization,
        }).create();

        this.group = await new GroupFactory({ organization: this.organization, price: 0 }).create();
        this.member = await new MemberFactory({
            organization: this.organization,
            user: this.portalUser,
            details: MemberDetails.create({
                firstName: 'Lotte',
                lastName: 'Peeters',
                email: this.portalUser.email,
                birthDay: new Date(1995, 4, 12),
            }),
        }).create();
        await new RegistrationFactory({ member: this.member, group: this.group }).create();
        await new MemberResponsibilityRecordFactory({
            member: this.member,
            organizationId: this.organization.id,
            responsibility,
            startDate: new Date(2024, 0, 1),
        }).create();
    }

    /** Someone who comes after `member` in the list of extracts to review. The document itself is not stored. */
    async addWaitingMember(firstName: string) {
        const member = await new MemberFactory({
            organization: this.organization,
            details: MemberDetails.create({ firstName, lastName: 'Janssens', birthDay: new Date(1996, 2, 3) }),
        }).create();
        await new RegistrationFactory({ member, group: this.group }).create();

        const record = new JudicialRecord();
        record.memberId = member.id;
        record.identityHash = member.identityHash!;
        record.reviewDecision = JudicialRecordReviewDecision.UnderReview;
        record.file = JudicialRecordFile.create({ reference: null, removedAt: new Date(), removedReason: JudicialRecordFileRemovedReason.Retention });
        // The list sorts on whole seconds, so in the same second the order would be random
        record.createdAt = new Date(Date.now() + 1000);
        await record.save();
    }

    async login(page: Page, user: User) {
        const token = await SessionService.createSession(user, { authenticatedAt: new Date() });
        await page.addInitScript(({ id, token }) => window.localStorage.setItem('token-' + id, token), {
            id: this.organization.id,
            token: JSON.stringify(new TokenStruct(token).encode({ version: Version })),
        });
    }

    /** From the start page of the member portal up to the confirmation that a reviewer will look at the document. */
    async deliver(page: Page) {
        await page.goto(WorkerData.urls.registration(this.organization.uri) + '/leden');

        const action = page.getByTestId('members-start-view').getByText('Uittreksel uit het strafregister').first();
        await expect(action).toBeVisible({ timeout: 30_000 });
        await action.click();

        await page.getByTestId('judicial-record-consent').click();
        await page.getByTestId('judicial-record-continue').filter({ visible: true }).click();

        await expect(page.getByTestId('judicial-record-pdf-upload').filter({ visible: true })).toBeVisible();
        await page.getByTestId('judicial-record-pdf-input').first().setInputFiles({ name: 'uittreksel.pdf', mimeType: 'application/pdf', buffer: PDF });

        const sendAnyway = page.getByTestId('judicial-record-send-anyway');
        await expect(sendAnyway).toBeVisible();
        await sendAnyway.click();

        await expect(page.getByTestId('judicial-record-success-view')).toBeVisible();
        await page.getByTestId('judicial-record-close').click();

        // Nothing is left to do, so the portal stops asking
        await expect(page.getByTestId('members-start-view')).toBeVisible();
        await expect(action).toHaveCount(0);
    }
}
