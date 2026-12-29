// test should always be imported first
import { test, setup } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type {
    Organization,
    User } from '@stamhoofd/models';
import {
    OrganizationFactory,
    Token,
    UserFactory,
} from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Permissions } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Logger, WorkerData } from '../helpers/index.js';

test.describe('Login', () => {
    let organization: Organization;
    let user: User;

    const organizationName = 'Test Organization';
    const email = 'john.doe@gmail.com';
    const password = 'testAbc123456';

    test.beforeAll(async () => {
        Logger.info('LOGIN BEFORE ALL');
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        organization = await new OrganizationFactory({
            name: organizationName,
        }).create();

        user = await new UserFactory({
            firstName: 'John',
            lastName: 'Doe',
            email,
            password,
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
        }).create();

        await SessionService.createSession(user);
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('happy path', async ({ page, pages }) => {
        await pages.dashboard.goto();

        if (STAMHOOFD.singleOrganization) {
            throw new Error('Unexpected test environment leaked');
        }

        // click search input and fill in organization name
        const searchInput = page.getByTestId('organization-search-input');
        await searchInput.click();
        await searchInput.fill(organizationName);

        // click organization
        await page
            .getByTestId('organization-button')
            .filter({ hasText: organizationName })
            .click();

        // fill in email
        const emailInput = page.getByTestId('email-input');
        await emailInput.click();
        await emailInput.fill(email);

        // fill in password
        const passwordInput = page.getByTestId('password-input');
        await passwordInput.click();
        await passwordInput.fill(password);

        // login
        await page.getByTestId('login-button').click();

        // wait for data-testid element to appear (h1 with name of organization)
        await page.locator('.account-switcher').waitFor();

        // check if page contains name of organization
        await expect(page.getByTestId('app-name')).toContainText(
            organizationName,
        );
    });

    test('opens an organization with one tap while the keyboard of a phone still composes the word', async ({ page, pages }) => {
        await pages.dashboard.goto();

        const searchInput = page.getByTestId('organization-search-input');
        await searchInput.click();
        await searchInput.pressSequentially('Test ');
        const result = page.getByTestId('organization-button').filter({ hasText: organizationName });
        await expect(result).toBeVisible();

        // The word only ends when the field loses the focus, during the tap on the result
        const session = await page.context().newCDPSession(page);
        await session.send('Input.imeSetComposition', { text: 'Organization', selectionStart: 12, selectionEnd: 12 });
        await expect(searchInput).toHaveValue(organizationName);
        await expect(result).toBeVisible();
        // Longer than the delay before a search starts
        await page.waitForTimeout(1500);
        await result.click();
        await expect(page.getByTestId('email-input')).toBeVisible();
    });

    test('shows an error at the password field when the password is empty', async ({ page, pages }) => {
        await pages.dashboard.goto();

        const searchInput = page.getByTestId('organization-search-input');
        await searchInput.click();
        await searchInput.fill(organizationName);

        await page
            .getByTestId('organization-button')
            .filter({ hasText: organizationName })
            .click();

        await page.getByTestId('email-input').fill(email);

        let loginRequests = 0;
        page.on('request', (request) => {
            if (new URL(request.url()).pathname.endsWith('/oauth/token')) {
                loginRequests++;
            }
        });

        await page.getByTestId('login-button').click();

        await expect(page.getByTestId('password-box')).toContainText('Vul jouw wachtwoord in');
        expect(loginRequests).toBe(0);
    });
});
