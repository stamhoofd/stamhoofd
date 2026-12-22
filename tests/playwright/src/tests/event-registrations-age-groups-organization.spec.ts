// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { User } from '@stamhoofd/models';
import { EventFactory, GroupFactory, MemberFactory, OrganizationFactory, RegistrationFactory, UserFactory } from '@stamhoofd/models';
import { appToUri, GroupType, PermissionRole, PermissionRoleDetailed, Permissions, ResourcePermissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { WorkerData } from '../helpers/index.js';

async function loginAs(page: Page, user: User) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));

    await page.addInitScript(({ scope, tokenString }) => {
        window.localStorage.setItem('token-' + scope, tokenString);
    }, { scope: user.organizationId ?? 'platform', tokenString });
}

async function seedActivity() {
    const welpenOnly = PermissionRoleDetailed.create({ name: 'Welpenleiding' });
    const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members], roles: [welpenOnly] }).create();
    await STPackageService.updateOrganizationPackages(organization.id);

    const welpen = await new GroupFactory({ organization, name: new TranslatedString('Welpen') }).create();
    const leiding = await new GroupFactory({ organization, name: new TranslatedString('Leiding') }).create();
    const eventGroup = await new GroupFactory({ organization, type: GroupType.EventRegistration, name: new TranslatedString('Weekend') }).create();
    const event = await new EventFactory({ organization, group: eventGroup, name: 'Weekend' }).create();

    const members = [
        { firstName: 'Wout', groups: [welpen] },
        { firstName: 'Lotte', groups: [welpen, leiding] },
        { firstName: 'Lars', groups: [leiding] },
        { firstName: 'Gust', groups: [] },
    ];
    for (const { firstName, groups } of members) {
        const member = await new MemberFactory({ organization, firstName, lastName: 'Peeters' }).create();
        await new RegistrationFactory({ member, group: eventGroup }).create();
        for (const group of groups) {
            await new RegistrationFactory({ member, group }).create();
        }
    }

    welpenOnly.resources = new Map([[PermissionsResourceType.Groups, new Map([
        [eventGroup.id, ResourcePermissions.create({ level: PermissionLevel.Read })],
        [welpen.id, ResourcePermissions.create({ level: PermissionLevel.Read })],
    ])]]);
    organization.privateMeta.roles = [welpenOnly];
    await organization.save();

    return { organization, event, welpenOnly };
}

async function showAgeGroups(page: Page) {
    await expect(page.getByTestId('table-row').filter({ hasText: 'Wout Peeters' })).toBeVisible();
    await page.getByTestId('table-head').click({ button: 'right' });
    await page.getByTestId('context-menu-item').filter({ hasText: 'Leeftijdsgroepen' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('table-head')).toContainText('Leeftijdsgroepen');
}

function row(page: Page, firstName: string) {
    return page.getByTestId('table-row').filter({ hasText: firstName + ' Peeters' });
}

test.describe('Age groups in the registrations of an activity @event-registrations-age-groups', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    test('an administrator can see in which age groups the participants are registered', async ({ page }) => {
        const { organization, event } = await seedActivity();
        const user = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        await loginAs(page, user);
        await page.setViewportSize({ width: 1400, height: 800 });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/activiteiten/${event.id}/inschrijvingen`);

        await showAgeGroups(page);
        await expect(row(page, 'Wout')).toContainText('Welpen');
        await expect(row(page, 'Lotte')).toContainText('Leiding, Welpen');
        await expect(row(page, 'Lars')).toContainText('Leiding');
        await expect(row(page, 'Gust')).toContainText('Geen');
        await expect(row(page, 'Gust')).not.toContainText('Welpen');
    });

    test('an administrator without access to an age group does not see it', async ({ page }) => {
        const { organization, event, welpenOnly } = await seedActivity();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ roles: [PermissionRole.create({ id: welpenOnly.id, name: welpenOnly.name })] }),
        }).create();
        await loginAs(page, user);
        await page.setViewportSize({ width: 1400, height: 800 });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/activiteiten/${event.id}/inschrijvingen`);

        await showAgeGroups(page);
        await expect(row(page, 'Wout')).toContainText('Welpen');
        await expect(row(page, 'Lotte')).toContainText('Welpen');
        await expect(row(page, 'Lars')).toContainText('Geen');
        await expect(page.getByTestId('table')).not.toContainText('Leiding');
    });
});
