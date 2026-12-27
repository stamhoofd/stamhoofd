// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Member, Organization, User } from '@stamhoofd/models';
import { EventFactory, GroupFactory, MemberFactory, OrganizationFactory, RegistrationFactory, UserFactory } from '@stamhoofd/models';
import { Attendance } from '@stamhoofd/models/models/Attendance.js';
import { appToUri, EventMeta, MemberDetails, NamedObject, OrganizationEventType, Permissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { AttendanceAnswer, AttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';

const hour = 60 * 60 * 1000;
const day = 24 * hour;

test.describe('Attendance', () => {
    let organization: Organization;
    let admin: User;
    let parent: User;
    let lotte: Member;
    let mats: Member;
    let eventId: string;

    test.beforeEach(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');

        organization = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        organization.privateMeta.featureFlags = ['table-list-view', attendanceFeatureFlag];
        await organization.save();

        const group = await new GroupFactory({ organization, name: new TranslatedString('Jeugdkoor'), price: 0 }).create();
        admin = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        parent = await new UserFactory({ organization }).create();

        const createMember = async (firstName: string) => {
            const member = await new MemberFactory({ organization, user: parent, details: MemberDetails.create({ firstName, lastName: 'Peeters' }) }).create();
            const registration = await new RegistrationFactory({ member, group }).create();
            // Long enough to see who is coming
            registration.registeredAt = new Date(Date.now() - 60 * day);
            await registration.save();
            return member;
        };
        lotte = await createMember('Lotte');
        mats = await createMember('Mats');

        const event = await new EventFactory({
            organization,
            name: 'Repetitie',
            typeId: OrganizationEventType.DEFAULT_ID,
            startDate: new Date(Date.now() + hour),
            endDate: new Date(Date.now() + 2 * hour),
            meta: EventMeta.create({ visible: true, attendanceEnabled: true, groups: [NamedObject.create({ id: group.id, name: 'Jeugdkoor' })] }),
        }).create();
        eventId = event.id;
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function openEvent(page: Page, user: User, url: string) {
        const token = await SessionService.createSession(user);
        await page.addInitScript(({ id, token }) => window.localStorage.setItem('token-' + id, token), {
            id: organization.id,
            token: JSON.stringify(new TokenStruct(token).encode({ version: Version })),
        });
        await page.goto(url);
        await page.getByText('Repetitie', { exact: true }).first().click();
    }

    const openInDashboard = async (page: Page) => await openEvent(page, admin, `${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/activiteiten`);
    const openAsParent = async (page: Page) => await openEvent(page, parent, `${WorkerData.urls.registration(organization.uri)}/activiteiten`);

    async function getSaved(member: Member) {
        const attendance = await Attendance.select().where('eventId', eventId).where('memberId', member.id).first(false);
        return attendance ? { answer: attendance.answer, reason: attendance.reason, result: attendance.result } : null;
    }

    test('a parent answers for both children, and gives a reason', async ({ page }) => {
        await openAsParent(page);
        const rows = page.getByTestId('attendance-answer-row');
        await expect(rows).toHaveCount(2);

        await rows.filter({ hasText: 'Lotte' }).getByRole('radio', { name: 'Komt', exact: true }).check({ force: true });
        await expect(page.getByTestId('who-is-coming')).toContainText('1 aanwezige');

        await rows.filter({ hasText: 'Mats' }).getByRole('radio', { name: 'Komt niet' }).check({ force: true });
        await page.getByRole('textbox', { name: 'Reden' }).fill('Ziek\nTerug op vrijdag');
        await page.getByRole('button', { name: 'Opslaan' }).click();
        await expect(rows.filter({ hasText: 'Mats' })).toContainText('Terug op vrijdag');

        await expect.poll(async () => await getSaved(mats)).toEqual({ answer: AttendanceAnswer.Absent, reason: 'Ziek\nTerug op vrijdag', result: null });
        expect(await getSaved(lotte)).toEqual({ answer: AttendanceAnswer.Present, reason: null, result: null });
    });

    test('an administrator records who is present, also after losing the connection', async ({ page }) => {
        await openInDashboard(page);
        await page.getByTestId('attendance-take').click();
        const tile = (name: string) => page.getByRole('checkbox', { name: new RegExp(name) });

        await page.route('**/attendances', async route => route.request().method() === 'PATCH' ? await route.abort('internetdisconnected') : await route.fallback());
        await tile('Lotte').click();
        await expect(tile('Lotte')).toBeChecked();
        await expect(page.getByTestId('attendance-unsaved')).toBeVisible();
        expect(await getSaved(lotte)).toBeNull();

        await page.unroute('**/attendances');
        await expect(page.getByTestId('attendance-unsaved')).toHaveCount(0);
        await expect.poll(async () => await getSaved(lotte)).toEqual({ answer: null, reason: null, result: AttendanceResult.Present });

        await page.goBack();
        await expect(page.getByTestId('attendance-overview')).toContainText('1 aanwezige');
        await expect(page.getByTestId('attendance-overview')).toContainText('Opgenomen');
    });

    test('an administrator changes an answer in the list, and records attendance from there', async ({ page }) => {
        await openInDashboard(page);
        await page.getByTestId('attendance-overview').getByRole('button', { name: /Verwacht/ }).click();
        await page.getByRole('button', { name: /Mats Peeters/ }).click();

        const sheet = page.getByTestId('edit-attendance-view');
        await sheet.getByRole('radio', { name: 'Komt niet' }).check({ force: true });
        await sheet.getByRole('textbox').fill('Op kamp');
        await expect(sheet.getByTestId('save-attendance')).toBeInViewport({ ratio: 1 });
        await sheet.getByTestId('save-attendance').click();
        await expect(sheet).toHaveCount(0);

        await expect(page.getByText('Op kamp')).toBeVisible();
        expect(await getSaved(mats)).toEqual({ answer: AttendanceAnswer.Absent, reason: 'Op kamp', result: null });

        await page.locator('button.icon.check-list:visible').click();
        await page.getByRole('checkbox', { name: /Lotte/ }).click();
        await page.goBack();
        await expect(page.getByRole('heading', { name: 'Opgenomen' }).first()).toBeVisible();
        await expect(page.getByText('Verontschuldigd').first()).toBeVisible();
        expect((await getSaved(lotte))?.result).toBe(AttendanceResult.Present);
    });
});
