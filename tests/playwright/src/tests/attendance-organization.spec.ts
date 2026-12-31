// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { EmailMocker } from '@stamhoofd/email';
import type { Member, Organization, User } from '@stamhoofd/models';
import { Event, EventFactory, GroupFactory, Member as MemberModel, MemberFactory, OrganizationFactory, Platform, Registration, RegistrationFactory, UserFactory } from '@stamhoofd/models';
import { Attendance } from '@stamhoofd/models/models/Attendance.js';
import { MemberTrust } from '@stamhoofd/models/models/MemberTrust.js';
import { appToUri, BooleanStatus, EventMeta, File, Image, MemberDetails, NamedObject, OrganizationEmail, OrganizationEventType, Permissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { AttendanceAnswer, AttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
import { MemberTrustStatus } from '@stamhoofd/structures/attendance/MemberTrust.js';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { ProfilePictureConsent } from '@stamhoofd/structures/members/ProfilePictureConsent.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { readFile } from 'node:fs/promises';
import XLSX from 'xlsx';
import { WorkerData } from '../helpers/index.js';

EmailMocker.infect();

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
            registration.registeredAt = new Date(Date.now() - 100 * day);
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
        // Resetting the database keeps the platform
        const platform = await Platform.getForEditing();
        platform.config.featureFlags = platform.config.featureFlags.filter(flag => flag !== profilePictureFeatureFlag);
        await platform.save();
        await WorkerData.resetDatabase();
    });

    async function signIn(page: Page, user: User) {
        const token = await SessionService.createSession(user);
        await page.addInitScript(({ id, token }) => window.localStorage.setItem('token-' + id, token), {
            id: organization.id,
            token: JSON.stringify(new TokenStruct(token).encode({ version: Version })),
        });
    }

    async function openEvent(page: Page, user: User, url: string) {
        await signIn(page, user);
        await page.goto(url);
        await page.getByText('Repetitie', { exact: true }).first().click();
    }

    const openInDashboard = async (page: Page) => await openEvent(page, admin, `${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/activiteiten`);
    const openAsParent = async (page: Page) => await openEvent(page, parent, `${WorkerData.urls.registration(organization.uri)}/activiteiten`);

    async function getSaved(member: Member) {
        const attendance = await Attendance.select().where('eventId', eventId).where('memberId', member.id).first(false);
        return attendance ? { answer: attendance.answer, reason: attendance.reason, result: attendance.result } : null;
    }

    async function getVisibility(member: Member) {
        return (await MemberModel.getByID(member.id))!.details.showInAttendances?.value ?? null;
    }

    test('a parent chooses again after an administrator replaced the picture', async ({ page }) => {
        organization.privateMeta.featureFlags.push(profilePictureFeatureFlag);
        await organization.save();
        lotte.details.showInAttendances = BooleanStatus.create({ value: true });
        lotte.details.profilePicture = Image.create({ source: new File({ id: 'new', server: 'https://example.com', path: 'new.png', size: 1 }) });
        lotte.details.profilePictureConsent = ProfilePictureConsent.create({ pictureId: 'previous', value: true });
        await lotte.save();
        const getPictureConsent = async () => (await MemberModel.getByID(lotte.id))!.details.pictureConsent;

        await openAsParent(page);
        const row = page.getByTestId('attendance-answer-row').filter({ hasText: 'Lotte' });
        await row.getByRole('radio', { name: 'Komt', exact: true }).check({ force: true });
        const question = page.getByTestId('attendance-visibility-view');
        await expect(question).toContainText('Mogen andere deelnemers de nieuwe profielfoto zien?');
        expect(await getPictureConsent()).toBeNull();
        await question.getByTestId('attendance-name').click();
        await expect(question).toHaveCount(0);
        expect(await getPictureConsent()).toBe(false);
        expect(await getVisibility(lotte)).toBe(true);

        // Not asked again
        await row.getByRole('radio', { name: 'Misschien' }).check({ force: true });
        await page.getByRole('button', { name: 'Geen reden' }).click();
        await expect(page.getByRole('button', { name: 'Geen reden' })).toHaveCount(0);
        await expect.poll(async () => (await getSaved(lotte))?.answer).toBe(AttendanceAnswer.Maybe);
        // Opens the choice itself: the question would cover this button
        await page.getByTestId('attendance-visibility-button').click();
        await expect(question).toContainText('Mogen andere leden zien of Lotte komt?');
    });

    test('a parent sets a nickname and hides the picture, and an administrator makes the member anonymous', async ({ page, browser }) => {
        const platform = await Platform.getForEditing();
        platform.config.featureFlags = [...platform.config.featureFlags, profilePictureFeatureFlag];
        await platform.save();
        lotte.details.showInAttendances = BooleanStatus.create({ value: true });
        lotte.details.profilePicture = Image.create({ source: new File({ id: 'new', server: 'https://example.com', path: 'new.png', size: 1 }) });
        lotte.details.profilePictureConsent = ProfilePictureConsent.create({ pictureId: lotte.details.profilePicture.id, value: true });
        await lotte.save();
        const getDetails = async () => (await MemberModel.getByID(lotte.id))!.details;

        await signIn(page, parent);
        await page.goto(`${WorkerData.urls.registration(organization.uri)}/leden`);
        await page.getByTestId('open-member-button').filter({ hasText: 'Lotte' }).click();
        const view = page.getByTestId('member-view');
        await view.getByTestId('view-actions-more').click();
        await page.getByText('Bijnaam instellen').click();
        await page.getByTestId('nickname-input').fill('Otter');
        await page.getByTestId('edit-nickname-view').getByTestId('save-button').click();
        await expect(view.locator('main h1')).toContainText('Otter');
        await expect(view.getByTestId('edit-nickname-button')).toBeVisible();
        expect((await getDetails()).nickname).toBe('Otter');

        await view.getByTestId('edit-nickname-button').click();
        await page.getByTestId('nickname-input').fill('');
        await page.getByTestId('edit-nickname-view').getByTestId('save-button').click();
        await expect(view.locator('main h1')).toContainText('Lotte Peeters');
        await expect(view.getByTestId('edit-nickname-button')).toHaveCount(0);
        expect((await getDetails()).nickname).toBeNull();

        await view.getByTestId('view-actions-more').click();
        await page.getByText('Profielfoto', { exact: true }).click();
        await page.getByText('Toon aan andere leden').click();
        await expect.poll(async () => (await getDetails()).pictureConsent).toBe(false);

        const context = await browser.newContext();
        const adminPage = await context.newPage();
        await signIn(adminPage, admin);
        await adminPage.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/leden/allemaal`);
        await adminPage.getByRole('button', { name: 'Open Lotte Peeters' }).click();
        const memberView = adminPage.locator('.member-segmented-view');
        await expect(memberView.locator('main h1')).toContainText('Lotte');
        await memberView.locator('button.more').first().click();
        await adminPage.getByText('Aanwezigheden', { exact: true }).last().click();
        await expect(adminPage.getByTestId('member-visibility')).toContainText('zonder profielfoto');
        await adminPage.getByTestId('hide-member').click();
        await adminPage.getByRole('button', { name: 'Maak anoniem' }).last().click();
        await expect(adminPage.getByTestId('member-visibility')).toContainText('is anoniem voor andere leden');
        expect(await getVisibility(lotte)).toBe(false);
        await context.close();
    });

    test('a parent answers for both children, and gives a reason', async ({ page }) => {
        await openAsParent(page);
        const rows = page.getByTestId('attendance-answer-row');
        await expect(rows).toHaveCount(2);

        await rows.filter({ hasText: 'Lotte' }).getByRole('radio', { name: 'Komt', exact: true }).check({ force: true });
        // Asked once per child, with the first answer
        const question = page.getByTestId('attendance-visibility-view');
        await expect(question).toContainText('Mogen andere leden zien of Lotte komt?');
        await question.getByPlaceholder('Lotte').fill('Otter');
        await question.getByTestId('attendance-name').click();
        await expect(question).toHaveCount(0);
        expect((await MemberModel.getByID(lotte.id))!.details.nickname).toBe('Otter');
        await expect(page.getByTestId('who-is-coming')).toContainText('1 aanwezige');

        await rows.filter({ hasText: 'Mats' }).getByRole('radio', { name: 'Komt niet' }).check({ force: true });
        await page.getByRole('textbox', { name: 'Reden' }).fill('Ziek\nTerug op vrijdag');
        await page.getByRole('button', { name: 'Opslaan' }).click();
        await question.getByTestId('attendance-anonymous').click();
        await expect(question).toHaveCount(0);
        await expect(rows.filter({ hasText: 'Mats' })).toContainText('Terug op vrijdag');
        await expect.poll(async () => await getVisibility(mats)).toBe(false);
        expect(await getVisibility(lotte)).toBe(true);

        // One of them changes their mind
        await page.getByTestId('attendance-visibility-button').click();
        await page.getByText('Anoniem', { exact: true }).click();
        await expect(question).toContainText('Mogen andere leden zien of Mats komt?');
        await question.getByTestId('attendance-name').click();
        await expect.poll(async () => await getVisibility(mats)).toBe(true);
        await page.getByTestId('attendance-visibility-button').click();
        await page.getByText('Mats', { exact: true }).last().click();
        await question.getByTestId('attendance-anonymous').click();
        await expect.poll(async () => await getVisibility(mats)).toBe(false);
        await expect(question).toHaveCount(0);

        // The list has what was loaded when it opens, and that can still be from before the last choice
        await expect(async () => {
            await page.getByTestId('who-is-coming').getByRole('button').click();
            await expect(page.getByText('Otter', { exact: true })).toBeVisible();
            const isAnonymous = await page.getByText('1 anoniem lid').isVisible();
            await page.goBack();
            expect(isAnonymous).toBe(true);
        }).toPass();
        await rows.filter({ hasText: 'Lotte' }).getByRole('radio', { name: 'Komt niet' }).check({ force: true });
        await page.getByRole('button', { name: 'Geen reden' }).click();
        await expect(page.getByRole('button', { name: 'Geen reden' })).toHaveCount(0);
        await rows.filter({ hasText: 'Lotte' }).getByRole('radio', { name: 'Komt', exact: true }).check({ force: true });
        await expect(page.getByTestId('who-is-coming')).toContainText('1 aanwezige');
        await expect(question).toHaveCount(0);

        await expect.poll(async () => await getSaved(mats)).toEqual({ answer: AttendanceAnswer.Absent, reason: 'Ziek\nTerug op vrijdag', result: null });
        await expect.poll(async () => await getSaved(lotte)).toEqual({ answer: AttendanceAnswer.Present, reason: null, result: null });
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
        // Everyone else is recorded too
        await expect.poll(async () => await getSaved(mats)).toEqual({ answer: null, reason: null, result: AttendanceResult.Absent });
        await expect(page.getByTestId('attendance-count')).toHaveText('1 van 2 aanwezig');

        // More choices, with the right mouse button on a computer
        await tile('Lotte').click({ button: 'right' });
        await page.getByTestId('context-menu-item').filter({ hasText: 'Verontschuldigd' }).click();
        await page.getByRole('textbox', { name: 'Reden' }).fill('Naar huis');
        await page.getByRole('button', { name: 'Opslaan' }).click();
        await expect(tile('Lotte')).not.toBeChecked();
        await expect.poll(async () => await getSaved(lotte)).toEqual({ answer: AttendanceAnswer.Absent, reason: 'Naar huis', result: AttendanceResult.Excused });
        await tile('Lotte').click();
        await expect.poll(async () => (await getSaved(lotte))?.result).toBe(AttendanceResult.Present);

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

        const recordFromList = async (name: RegExp, member: Member, result: AttendanceResult) => {
            await page.getByRole('checkbox', { name }).click();
            await expect.poll(async () => (await getSaved(member))?.result).toBe(result);
        };
        // The first tap already changes the table below, the second one comes after that
        await page.locator('button.icon.check-list-filled:visible').click();
        await recordFromList(/Lotte/, lotte, AttendanceResult.Present);
        await recordFromList(/Mats/, mats, AttendanceResult.Present);
        await page.goBack();
        await expect(page.getByRole('button', { name: /Mats/ })).toBeVisible();
        await expect(page.getByText('Verontschuldigd', { exact: true })).toHaveCount(0);

        // Also the changes of a second time
        await page.locator('button.icon.check-list-filled:visible').click();
        await recordFromList(/Mats/, mats, AttendanceResult.Excused);
        await page.goBack();
        await expect(page.getByText('Verontschuldigd', { exact: true }).first()).toBeVisible();
        expect((await getSaved(lotte))?.result).toBe(AttendanceResult.Present);
    });

    test('an administrator finds a member by nickname, and opens the attendance of that member', async ({ page }) => {
        mats.details.nickname = 'Bever';
        await mats.save();
        const event = (await Event.getByID(eventId))!;
        event.startDate = new Date(Date.now() - 2 * hour);
        event.endDate = new Date(Date.now() - hour);
        await event.save();
        for (const [member, result] of [[mats, AttendanceResult.Present], [lotte, null]] as const) {
            const attendance = new Attendance();
            Object.assign(attendance, { eventId, memberId: member.id, answer: AttendanceAnswer.Present, result });
            await attendance.save();
        }
        await signIn(page, admin);
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/leden/allemaal`);

        const openMember = async (search: string, name: string) => {
            await page.getByPlaceholder('Zoeken').first().fill(search);
            await page.getByRole('button', { name: `Open ${name}` }).click();
        };
        await openMember('bever', 'Mats Peeters');
        const box = page.getByTestId('member-attendance-box');
        await expect(box).toContainText('1 van de 1 keer aanwezig');
        await box.getByRole('button').click();
        const view = page.getByTestId('member-attendances-view');
        await expect(view).toContainText('Repetitie');
        await page.keyboard.press('Escape');
        await expect(view).toHaveCount(0);

        // Also through the menu
        await page.locator('.popup .button.icon.more:visible').first().click();
        await page.getByTestId('context-menu-item').filter({ hasText: 'Aanwezigheden' }).click();
        await expect(view).toContainText('Repetitie');
        await page.keyboard.press('Escape');
        await expect(view).toHaveCount(0);
        await page.keyboard.press('Escape');

        // Nothing was recorded yet
        await openMember('lotte', 'Lotte Peeters');
        await expect(page.getByRole('heading', { name: 'Lotte' }).last()).toBeVisible();
        await expect(box).toHaveCount(0);
    });

    test('an administrator confirms, declines or unsubscribes members who registered online', async ({ page }) => {
        for (const member of [lotte, mats]) {
            const registration = await Registration.select().where('memberId', member.id).first(true);
            registration.registeredAt = new Date();
            await registration.save();
        }
        const getTrust = async (member: Member) => (await MemberTrust.select().where('memberId', member.id).first(false))?.status ?? null;
        await signIn(page, admin);
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/leden/allemaal`);
        const notice = page.getByTestId('new-member-notice');

        await page.getByRole('button', { name: 'Open Lotte Peeters' }).click();
        await expect(notice).toContainText('Lotte werd online ingeschreven');
        await notice.getByTestId('confirm-member').click();
        await expect(notice).toHaveCount(0);
        expect(await getTrust(lotte)).toBe(MemberTrustStatus.Trusted);
        await page.keyboard.press('Escape');

        await page.getByRole('button', { name: 'Open Mats Peeters' }).click();
        await expect(notice).toContainText('Mats werd online ingeschreven');
        await notice.getByTestId('decline-member').click();
        await page.getByTestId('context-menu-item').filter({ hasText: 'Uitschrijven' }).click();
        const checkout = page.getByTestId('save-view');
        await expect(checkout).toContainText('Mats');
        // Nothing changes until it is confirmed
        await checkout.getByRole('button', { name: 'Annuleren' }).click();
        await expect(checkout).toHaveCount(0);
        expect(await getTrust(mats)).toBeNull();

        await notice.getByTestId('decline-member').click();
        await page.getByTestId('context-menu-item').filter({ hasText: 'Nog niet vertrouwen' }).click();
        await expect(notice).toHaveCount(0);
        expect(await getTrust(mats)).toBe(MemberTrustStatus.Declined);

        // Can still be changed
        await page.locator('.popup .button.icon.more:visible').first().click();
        await page.getByTestId('context-menu-item').filter({ hasText: 'Vertrouwen' }).click();
        await expect.poll(() => getTrust(mats)).toBe(MemberTrustStatus.Trusted);
    });

    test('an administrator compares the attendance of the members in a table', async ({ page }) => {
        const createPast = async (name: string, daysAgo: number, results: [Member, AttendanceResult][]) => {
            const { meta } = (await Event.getByID(eventId))!;
            const startDate = new Date(Date.now() - daysAgo * day);
            const event = await new EventFactory({ organization, name, typeId: OrganizationEventType.DEFAULT_ID, startDate, endDate: new Date(startDate.getTime() + hour), meta }).create();
            for (const [member, result] of results) {
                const attendance = new Attendance();
                Object.assign(attendance, { eventId: event.id, memberId: member.id, result });
                await attendance.save();
            }
            return event;
        };
        const event = await createPast('Stemvorming', 2, [[lotte, AttendanceResult.Present], [mats, AttendanceResult.Absent]]);
        await createPast('Concert', 1, [[lotte, AttendanceResult.Present], [mats, AttendanceResult.Excused]]);

        await signIn(page, admin);
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/leden/allemaal`);
        await expect(page.getByRole('button', { name: 'Open Mats Peeters' })).toBeVisible();
        await page.getByTestId('more-button').click();
        await page.getByTestId('context-menu-item').filter({ hasText: 'Aanwezigheden' }).click();

        // The last event first
        const view = page.getByTestId('compare-attendances-view');
        const getStatuses = async (name: string) => await view.getByRole('row').filter({ hasText: name }).getByRole('img').evaluateAll(icons => icons.map(icon => icon.getAttribute('aria-label')));
        await expect.poll(() => getStatuses('Lotte')).toEqual(['Aanwezig', 'Aanwezig']);
        expect(await getStatuses('Mats')).toEqual(['Verontschuldigd', 'Afwezig']);
        await view.getByRole('img', { name: 'Afwezig' }).hover();
        await expect(page.getByRole('tooltip')).toContainText('Stemvorming');

        // Correct one, with a reason
        await view.getByRole('img', { name: 'Afwezig' }).click();
        const menuItem = (name: string) => page.getByTestId('context-menu-item').filter({ hasText: name });
        await menuItem('Verontschuldigd').click();
        const reason = page.getByRole('textbox', { name: 'Reden' });
        await reason.fill('Op kamp');
        await page.getByRole('button', { name: 'Opslaan' }).click();
        await expect(reason).toHaveCount(0);
        await expect.poll(() => getStatuses('Mats')).toEqual(['Verontschuldigd', 'Verontschuldigd']);
        expect(await Attendance.select().where('eventId', event.id).where('memberId', mats.id).first(true)).toMatchObject({ result: AttendanceResult.Excused, reason: 'Op kamp' });

        // And see the reason again
        await view.getByRole('row').filter({ hasText: 'Mats' }).getByRole('img').nth(1).click();
        await menuItem('Reden bekijken of wijzigen').click();
        await expect(reason).toHaveValue('Op kamp');
        await page.getByRole('button', { name: 'Annuleren' }).click();
        await expect(reason).toHaveCount(0);

        // The name opens the member above the comparison
        const member = page.locator('.member-segmented-view');
        await view.getByRole('button', { name: /Mats/ }).click();
        await expect(member).toContainText('2 verontschuldigd');
        await page.keyboard.press('Escape');
        await expect(member).toHaveCount(0);

        await view.getByRole('radio', { name: 'Samenvatting' }).click();
        const mine = view.getByTestId('attendance-totals').filter({ hasText: 'Mats Peeters' });
        await expect(mine).toContainText('0 van de 2 keer');
        await expect(mine).toContainText('100% verontschuldigd');
        await expect(view.getByTestId('attendance-totals').filter({ hasText: 'Lotte Peeters' })).toContainText('100% aanwezig');

        const downloading = page.waitForEvent('download');
        await page.getByTestId('export-attendances').click();
        const path = test.info().outputPath('aanwezigheden.xlsx');
        await (await downloading).saveAs(path);
        const workbook = XLSX.read(await readFile(path));
        expect(workbook.SheetNames).toEqual(['Samenvatting', 'Tijdlijn']);
        const getRows = (name: string) => XLSX.utils.sheet_to_json<(string | number)[]>(workbook.Sheets[name], { header: 1 });
        expect(getRows('Samenvatting')).toContainEqual(['Mats', 'Peeters', 0, 2, 0, 2, 0]);
        expect(getRows('Tijdlijn')).toContainEqual(['Mats', 'Peeters', 'Verontschuldigd', 'Verontschuldigd']);

        await mine.click();
        await expect(member).toContainText('Mats');
    });

    test('an administrator lets members answer until the end, and a parent answers during the event', async ({ page, browser }) => {
        await openInDashboard(page);
        await page.getByText('Wijzig de naam, beschrijving').click();
        const deadline = page.getByTestId('attendance-by-members').getByRole('combobox');
        const days = page.getByTestId('attendance-days-before');
        await expect(deadline).toHaveValue('start');
        await expect(days).toHaveCount(0);
        await deadline.selectOption('days');
        await days.click();
        await page.keyboard.press('ControlOrMeta+A');
        await page.keyboard.type('12');
        await page.getByRole('button', { name: 'Opslaan' }).click();
        await expect(deadline).toHaveCount(0);
        await expect.poll(async () => (await Event.getByID(eventId))!.meta.attendanceDaysBefore).toBe(12);

        const parentPage = await (await browser.newContext()).newPage();
        await openAsParent(parentPage);
        const period = parentPage.getByTestId('attendance-answer-period');
        await expect(period).toHaveText('Je kan niet meer antwoorden.');
        await expect(parentPage.getByTestId('attendance-answer-row').getByRole('radio').first()).toBeDisabled();

        await page.getByText('Wijzig de naam, beschrijving').click();
        await expect(deadline).toHaveValue('days');
        await deadline.selectOption('end');
        await page.getByRole('button', { name: 'Opslaan' }).click();
        await expect.poll(async () => (await Event.getByID(eventId))!.meta.attendanceDaysBefore).toBeNull();

        // Running now
        const event = (await Event.getByID(eventId))!;
        event.startDate = new Date(Date.now() - hour);
        await event.save();
        await parentPage.goto(`${WorkerData.urls.registration(organization.uri)}/activiteiten`);
        await parentPage.getByText('Repetitie', { exact: true }).first().click();
        await expect(period).toContainText('Je kan antwoorden tot');
        await parentPage.getByTestId('attendance-answer-row').filter({ hasText: 'Lotte' }).getByRole('radio').first().click({ force: true });
        await expect.poll(async () => (await getSaved(lotte))?.answer).toBe(AttendanceAnswer.Present);
        await parentPage.context().close();
    });

    test('an administrator sends the invitation without changing it', async ({ page }) => {
        EmailMocker.transactional.reset();
        EmailMocker.broadcast.reset();
        organization.privateMeta.emails.push(OrganizationEmail.create({ email: `koor-${WorkerData.id}@example.com`, name: 'Koor', default: true }));
        await organization.save();
        lotte.details.email = `lotte-${WorkerData.id}@example.com`;
        lotte.details.birthDay = new Date('1990-01-01');
        await lotte.save();

        await openInDashboard(page);
        await page.getByTestId('attendance-overview').getByRole('button', { name: 'Uitnodigen' }).click();
        await page.getByTestId('context-menu-item').filter({ hasText: 'Iedereen' }).click();
        const subject = page.locator('#mail-subject');
        await expect(subject).toHaveValue('Kom je? Repetitie');
        await expect(page.locator('.ProseMirror').first()).toContainText('Kom je naar deze activiteit?');
        await page.locator('form').filter({ has: subject }).first().evaluate((form: HTMLFormElement) => form.requestSubmit());

        const settings = page.locator('.st-view', { has: page.locator('h1', { hasText: 'Bericht versturen' }) }).last();
        await settings.getByRole('button', { name: 'Versturen' }).click();
        await page.getByTestId('centered-message').getByRole('button', { name: 'Versturen' }).click();

        const find = async () => (await EmailMocker.getSucceededEmails()).find(email => email.to.includes(lotte.details.email!));
        await expect.poll(async () => !!await find(), { timeout: 20_000 }).toBe(true);
        const { html, text } = (await find())!;
        expect(html).toContain('Laat weten of je komt');
        expect(html).toContain('activiteiten');
        expect(text).toContain('Kom je naar deze activiteit?');
        expect(html).not.toContain('{{');
    });
});
