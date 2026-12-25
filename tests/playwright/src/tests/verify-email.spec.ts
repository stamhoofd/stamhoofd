// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { MFATestHelper, STPackageService } from '@stamhoofd/backend/tests/helpers';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { EmailMocker } from '@stamhoofd/email';
import { EmailTemplateFactory, EmailVerificationCode, Organization, OrganizationFactory, Token, User, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { AcquisitionType, EmailTemplateType, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { OnboardingScenario } from '../flows/OnboardingScenario.js';
import { WorkerData } from '../helpers/index.js';
import { selectCountry } from '../helpers/selectCountry.js';

EmailMocker.infect();

/**
 * These tests cover all the places that should end up on the VerifyEmail route:
 *  1. After logging in as an unverified user
 *  2. After signing up at an existing organization
 *  3. After signing up a new organization (organization mode only)
 *  4. After changing the email address of a user with two-factor authentication
 *  5. Opening the verification link from the email (token + code)
 *  6. Reloading the verify email page (token, but no code)
 *
 * In every scenario we also check:
 *  - the url of the verify email view (/verify-email or /verify-email/<organization-uri>)
 *  - that entering the code (manually or automatically via the link) shows the success toast,
 *    navigates to the correct place (resolved by the auto app based on the user's permissions
 *    and context) and sets the verified column on the user
 *
 * They are run in three environments: organization mode, platform mode and
 * single organization mode (platform mode with a fixed organization).
 *
 * Routing setup is based on routing.spec.ts.
 */

const PASSWORD = 'testAbc123456';
const VERIFY_EMAIL_VIEW = '[data-testid="verify-email-view"]';
const MEMBERS_START_VIEW = '[data-testid="members-start-view"]';

/**
 * Environment specific data for the shared scenarios.
 */
type EnvContext = {
    domain: string;
    /** Organization the verify email view is scoped to, or null when unscoped (platform mode) */
    scope: Organization | null;
    /** Organization whose uri is part of the verify-email url (organization mode only) */
    uriOrganization: Organization | null;
    /** Organization the unverified user belongs to (organization mode only) */
    userOrganization: Organization | undefined;
    /** Url that shows a login view where the login and signup flows can be started */
    loginUrl: string;
    /** Expected url of the member portal where users without permissions land after verification */
    memberPortalUrl: string;
    /** Member portal url after opening the emailed link, when that link is on another domain */
    emailedLinkMemberPortalUrl?: string;
};

function randomEmail(prefix: string) {
    return prefix + '-' + Math.floor(Math.random() * 1_000_000_000) + '@example.com';
}

async function expectVerifyEmailView(page: Page) {
    await expect(page.locator(VERIFY_EMAIL_VIEW)).toBeVisible();
}

async function expectVerifyEmailViewWithToken(page: Page, token: string) {
    await expect(page.locator('[data-token="' + token + '"]')).toBeVisible();
}

/**
 * The title follows an illustration, so it does not receive the default first-child title styles.
 */
async function expectVerifyEmailLayout(page: Page) {
    const view = page.locator(VERIFY_EMAIL_VIEW);
    const title = view.locator('main h1');
    const codeInput = view.locator('.code-input-container');

    await expect(title).toBeVisible();
    await expect(codeInput).toBeVisible();

    const { fontSize, titleTextBottom } = await title.evaluate((el) => {
        const titleText = document.createRange();
        titleText.selectNodeContents(el);

        return {
            fontSize: parseFloat(getComputedStyle(el).fontSize),
            titleTextBottom: titleText.getBoundingClientRect().bottom,
        };
    });
    expect(fontSize).toBeGreaterThanOrEqual(24);

    const codeInputTop = await codeInput.evaluate(el => el.getBoundingClientRect().top);
    expect(codeInputTop - titleTextBottom).toBeGreaterThanOrEqual(10);
}

async function checkScopedTo({ page, organization }: { page: Page; organization: Organization | null }) {
    await expect(page.locator('[data-organization-scope="' + (organization?.id ?? null) + '"]')).toBeVisible();
}

/**
 * Create an unverified user + the matching verification code (the one that would
 * normally be sent by email). Returns the user and the generated token/code.
 */
async function createUnverifiedUser({ organization, email }: { organization?: Organization; email: string }) {
    const user = await new UserFactory({
        organization,
        email,
        password: PASSWORD,
        verified: false,
    }).create();

    const verificationCode = await EmailVerificationCode.createFor(user, email);

    return { user, token: verificationCode.token, code: verificationCode.code };
}

/**
 * Fetch the verification code that the backend created (and would have emailed)
 * for a user that signed up via the UI.
 */
async function getVerificationCode(email: string): Promise<EmailVerificationCode> {
    const codes = await EmailVerificationCode.where({ email }, { limit: 1 });
    if (codes.length === 0) {
        throw new Error('No verification code found in the database for ' + email);
    }
    return codes[0];
}

async function createVerifyEmailTemplates() {
    await new EmailTemplateFactory({ type: EmailTemplateType.VerifyEmail, html: '<p>{{confirmEmailUrl}}</p>', text: '{{confirmEmailUrl}}' }).create();
    await new EmailTemplateFactory({ type: EmailTemplateType.VerifyEmailWithoutCode, html: '<p>{{confirmEmailUrl}}</p>', text: '{{confirmEmailUrl}}' }).create();
}

/**
 * The link in the most recent verification email sent to this address.
 */
async function getEmailedVerifyEmailUrl(email: string): Promise<string> {
    const findEmail = async () => (await EmailMocker.getSucceededEmails()).filter(e => e.to.includes(email)).at(-1);
    await expect.poll(findEmail, { timeout: 20_000 }).toBeDefined();

    const url = (await findEmail())!.text?.trim();
    expect(url).toMatch(/^https:\/\/\S+$/);
    return url!;
}

/**
 * Build the verify-email url as it would appear in the verification email.
 */
function buildVerifyEmailUrl({ domain, uriOrganization, token, email, code }: { domain: string; uriOrganization: Organization | null; token: string; email: string; code?: string }) {
    const params = new URLSearchParams();
    params.set('token', token);
    params.set('email', email);
    if (code) {
        params.set('code', code);
    }
    return domain + '/verify-email' + (uriOrganization ? '/' + uriOrganization.uri : '') + '?' + params.toString();
}

/**
 * Check the url of the verify email view: /verify-email when unscoped or scoped via
 * the domain (platform and single organization mode), /verify-email/<uri> in organization mode.
 */
async function expectVerifyEmailUrl(page: Page, options: { uriOrganization: Organization | null; token: string; email: string }) {
    const expectedPath = '/nl-BE/verify-email' + (options.uriOrganization ? '/' + options.uriOrganization.uri : '');

    // The url is only updated after a certain timeout, so allow some retries
    await expect(page).toHaveURL(url => url.pathname === expectedPath, { timeout: 5_000 });

    // TODO: the token and email query parameters are not yet added to the url when the app
    // navigates to the verify email view internally. Enable these checks once they are set,
    // so the view also survives a reload right after login/signup:
    await expect(page).toHaveURL(url => url.searchParams.get('token') === options.token, { timeout: 5_000 });
    await expect(page).toHaveURL(url => url.searchParams.get('email') === options.email, { timeout: 5_000 });
}

/**
 * Manually enter the verification code in the code input (submits automatically when complete).
 */
async function fillCode(page: Page, code: string) {
    const input = page.getByTestId('code-input');
    await input.locator('input').nth(0).fill(code);
}

async function expectVerifiedToast(page: Page) {
    // The toast hides automatically after 8 seconds, so it should be checked right after submitting
    // We need a short timeout. If the code is invalid, there is chance the token expires and the verifyEmailView is closed automatically.
    await expect(page.getByTestId('toast-email-verification-succeeded')).toBeVisible({ timeout: 5_000 });
}

/**
 * Users without permissions are redirected to the member portal by the auto app.
 */
async function expectMemberPortal(page: Page, expectedUrl: string) {
    await expect(page.locator(MEMBERS_START_VIEW)).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(expectedUrl, { timeout: 15_000 });
}

async function expectUserVerified(userId: string | null) {
    expect(userId).not.toBeNull();
    const user = await User.getByID(userId!);
    expect(user?.verified).toBe(true);
}

/**
 * Fill in the login form (the login view should already be visible) and submit.
 */
async function openLoginOnMembersLogin(page: Page) {
    await expect(page.getByTestId('members-home-view')).toBeVisible();
    await page.getByTestId('open-login-button').click();
}

/**
 * Fill in the login form (the login view should already be visible) and submit.
 */
async function loginViaUI(page: Page, { email, password }: { email: string; password: string }) {
    await expect(page.locator('[data-testid="login-view"]')).toBeVisible();

    const emailInput = page.getByTestId('email-input');
    await emailInput.click();
    await emailInput.fill(email);

    const passwordInput = page.getByTestId('password-input');
    await passwordInput.click();
    await passwordInput.fill(password);

    await page.getByTestId('login-button').click();
}

/**
 * Sign in by setting the token in local storage (same as routing.spec.ts). The session is
 * fresh, like the one a login through the form produces: changing the email address is a
 * credential change and needs a recent authentication.
 */
async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user, { authenticatedAt: new Date() });
    const tokenString = JSON.stringify(
        new TokenStruct(token).encode({ version: Version }),
    );

    const organizationId = user.organizationId;
    await page.addInitScript(({ organizationId, tokenString }) => {
        window.localStorage.removeItem('user-platform');

        if (organizationId) {
            window.localStorage.removeItem('user-' + organizationId);
            window.localStorage.setItem('token-' + organizationId, tokenString);
        } else {
            window.localStorage.setItem('token-platform', tokenString);
        }
    }, { organizationId, tokenString });
}

/**
 * Fill in the login form (the login view should already be visible) and submit.
 */
async function openSignupOnMembersLogin(page: Page) {
    await expect(page.getByTestId('members-home-view')).toBeVisible();
    await page.getByTestId('open-signup-button').click();
}

/**
 * Open the "create account" form from a visible login view and sign up with a new account.
 */
async function signupViaUI(page: Page, { email, password }: { email: string; password: string }) {
    const form = page.locator('form.signup-view');
    await expect(form).toBeVisible();

    await form.getByTestId('email-input').fill(email);
    await form.getByTestId('new-password-input').fill(password);
    await form.getByTestId('confirm-password-input').fill(password);

    // Accept all required policy checkboxes (their amount depends on the configuration).
    // Target the label (default testid of the Checkbox component): the real <input> is
    // visually hidden, check() on the label forwards to it.
    const policies = form.getByTestId('checkbox');
    const count = await policies.count();
    for (let i = 0; i < count; i++) {
        await policies.nth(i).check();
    }

    await form.getByTestId('save-button').click();
}

/**
 * Sign up a brand new organization through the onboarding flow (/aansluiten).
 * This is the same flow as onboarding-organization.spec.ts, but we stop as soon
 * as we reach the verify email view.
 */
async function signupNewOrganizationViaUI(page: Page, { name, email, password }: { name: string; email: string; password: string }) {
    await page.goto(WorkerData.urls.dashboard + '/aansluiten');

    // Step 1: organization details
    await page.getByTestId('organization-type-option').filter({ hasText: 'Jeugd' }).click();
    await page.getByTestId('organization-name-input').fill(name);
    await page.getByTestId('city-only-input').fill('Wetteren');
    await selectCountry(page, page, 'BE');
    await page.getByTestId('acquisition-' + AcquisitionType.Recommended).check();
    await page.getByTestId('signup-form').getByTestId('save-button').click();

    // Step 2: account details
    await page.getByTestId('first-name-input').fill('voornaam');
    await page.getByTestId('last-name-input').fill('achternaam');
    await page.getByTestId('email-input').fill(email);
    await page.getByTestId('password-input').fill(password);
    await page.getByTestId('accept-privacy-input').check();
    await page.getByTestId('accept-terms-input').check();
    await page.getByTestId('accept-data-agreement-input').check();
    await page.getByTestId('signup-account-form').getByTestId('save-button').click();
}

/**
 * The scenarios that are identical in all three environments. The context getter is
 * evaluated inside the tests, after the beforeAll hooks of the environment have run.
 */
function defineCommonScenarios(getContext: () => EnvContext) {
    test('after logging in as an unverified user', async ({ page }) => {
        const ctx = getContext();
        const email = randomEmail('verify-login');
        const { user, token, code } = await createUnverifiedUser({ organization: ctx.userOrganization, email });

        await page.goto(ctx.loginUrl);

        if (ctx.scope && ctx.scope.meta.packages.useMembers && STAMHOOFD.userMode === 'organization') {
            await openLoginOnMembersLogin(page);
        }
        await loginViaUI(page, { email, password: PASSWORD });

        await expectVerifyEmailView(page);
        await expectVerifyEmailViewWithToken(page, token);
        await expectVerifyEmailUrl(page, { uriOrganization: ctx.uriOrganization, token, email });

        await fillCode(page, code);
        await expectVerifiedToast(page);
        await expectMemberPortal(page, ctx.memberPortalUrl);
        await expectUserVerified(user.id);
    });

    test('after signing up at an existing organization', async ({ page }) => {
        const ctx = getContext();
        const email = randomEmail('verify-signup');

        await page.goto(ctx.loginUrl);

        if (ctx.scope && ctx.scope.meta.packages.useMembers && STAMHOOFD.userMode === 'organization') {
            await openSignupOnMembersLogin(page);
        } else {
            await expect(page.locator('[data-testid="login-view"]')).toBeVisible();
            await page.getByTestId('signup-account-link').click();
        }
        await signupViaUI(page, { email, password: PASSWORD });

        await expectVerifyEmailView(page);

        const verificationCode = await getVerificationCode(email);
        await expectVerifyEmailViewWithToken(page, verificationCode.token);

        await expectVerifyEmailUrl(page, { uriOrganization: ctx.uriOrganization, token: verificationCode.token, email });

        await fillCode(page, verificationCode.code);
        await expectVerifiedToast(page);
        await expectMemberPortal(page, ctx.memberPortalUrl);
        await expectUserVerified(verificationCode.userId);
    });

    test('after changing the email address as a user with two-factor authentication', async ({ page }) => {
        const ctx = getContext();
        const email = randomEmail('verify-change-2fa');
        const newEmail = randomEmail('verify-changed-2fa');

        const user = await new UserFactory({
            organization: ctx.userOrganization,
            email,
            password: PASSWORD,
        }).create();
        await MFATestHelper.addConfirmedTOTP(user);

        await loginAs({ page, user });
        await page.goto(ctx.loginUrl);

        await test.step('Change the email address in the account settings', async () => {
            await page.locator('.account-switcher').click({ timeout: 20_000 });

            const accountView = page.locator('#account-view');
            await expect(accountView).toBeVisible({ timeout: 20_000 });
            await accountView.getByTestId('email-input').fill(newEmail);
            await accountView.locator('#submit').click();
        });

        // The app doesn't get the token: the change can only be confirmed with the emailed link
        await expect(page.getByTestId('centered-message')).toContainText(newEmail);
        await page.getByTestId('centered-message-button').click();

        await test.step('Open the link in the email', async () => {
            await page.goto(await getEmailedVerifyEmailUrl(newEmail));
        });

        // The user already passed their second factor when they signed in: verifying a new
        // email address may not ask for it again.
        await expectVerifiedToast(page);
        await expect(page.getByTestId('choose-mfa-method-view')).toBeHidden();

        expect((await User.getByID(user.id))?.email).toBe(newEmail);
    });

    test('changing the email address in the account settings', async ({ page }) => {
        const ctx = getContext();
        const email = randomEmail('verify-change');
        const newEmail = randomEmail('verify-changed');
        const user = await new UserFactory({ organization: ctx.userOrganization, email, password: PASSWORD }).create();

        const pageErrors: string[] = [];
        page.on('pageerror', error => pageErrors.push(error.message));

        await loginAs({ page, user });
        await page.goto(ctx.loginUrl);

        const accountView = page.locator('#account-view');
        await test.step('Change the email address in the account settings', async () => {
            await page.locator('.account-switcher').click({ timeout: 20_000 });
            await expect(accountView).toBeVisible({ timeout: 20_000 });
            await accountView.getByTestId('email-input').fill(newEmail);
            await accountView.locator('#submit').click();
        });

        await test.step('The new email address waits for the link in the email', async () => {
            const message = page.getByTestId('centered-message');
            await expect(message).toBeVisible();
            await expect(message).toContainText('Bevestig jouw nieuwe e-mailadres');
            await expect(message).toContainText(newEmail);
            await message.getByTestId('centered-message-button').click();
            await expect(message).toBeHidden();
        });

        // Back on the member portal. There is no code to enter: checked first, because the code
        // view closes itself after a while.
        await expect(page.locator(VERIFY_EMAIL_VIEW)).toHaveCount(0);
        await expect(accountView).toBeHidden();
        await expectMemberPortal(page, ctx.memberPortalUrl);
        expect((await User.getByID(user.id))?.email).toBe(email);

        await test.step('Open the link in the email', async () => {
            await page.goto(await getEmailedVerifyEmailUrl(newEmail));
            await expectVerifiedToast(page);
            await expectMemberPortal(page, ctx.emailedLinkMemberPortalUrl ?? ctx.memberPortalUrl);
        });
        expect((await User.getByID(user.id))?.email).toBe(newEmail);

        await test.step('The account settings show the new email address', async () => {
            await page.locator('.account-switcher').click({ timeout: 20_000 });
            await expect(accountView.getByTestId('email-input')).toHaveValue(newEmail);
        });

        expect(pageErrors).toEqual([]);
    });

    test('opening the verification link with token and code verifies automatically', async ({ page }) => {
        const ctx = getContext();
        const email = randomEmail('verify-link');
        const { user, token, code } = await createUnverifiedUser({ organization: ctx.userOrganization, email });

        await page.goto(buildVerifyEmailUrl({ domain: ctx.domain, uriOrganization: ctx.uriOrganization, token, email, code }));

        // The code is submitted automatically on load
        await expectVerifiedToast(page);
        await expectMemberPortal(page, ctx.memberPortalUrl);
        await expectUserVerified(user.id);
    });

    test('opening the link in the verification email after logging in', async ({ page }) => {
        const ctx = getContext();
        const email = randomEmail('verify-emailed-link');
        const { user } = await createUnverifiedUser({ organization: ctx.userOrganization, email });

        await page.goto(ctx.loginUrl);

        if (ctx.scope && ctx.scope.meta.packages.useMembers && STAMHOOFD.userMode === 'organization') {
            await openLoginOnMembersLogin(page);
        }
        await loginViaUI(page, { email, password: PASSWORD });
        await expectVerifyEmailView(page);

        await page.goto(await getEmailedVerifyEmailUrl(email));

        await expectVerifiedToast(page);
        await expectMemberPortal(page, ctx.emailedLinkMemberPortalUrl ?? ctx.memberPortalUrl);
        await expectUserVerified(user.id);
    });

    test('reloading the verify email page with a token but no code', async ({ page }) => {
        const ctx = getContext();
        const email = randomEmail('verify-reload');
        const { user, token, code } = await createUnverifiedUser({ organization: ctx.userOrganization, email });

        await page.goto(buildVerifyEmailUrl({ domain: ctx.domain, uriOrganization: ctx.uriOrganization, token, email }));

        await expectVerifyEmailView(page);
        await expectVerifyEmailViewWithToken(page, token);
        await expectVerifyEmailLayout(page);

        await checkScopedTo({ page, organization: ctx.scope });
        await expectVerifyEmailUrl(page, { uriOrganization: ctx.uriOrganization, token, email });

        await fillCode(page, code);
        await expectVerifiedToast(page);
        await expectMemberPortal(page, ctx.memberPortalUrl);
        await expectUserVerified(user.id);
    });
}

test.describe('Verify email routing @verify-email', () => {
    const domain = WorkerData.urls.dashboard;

    test.describe('Organization mode', () => {
        let organization: Organization;

        test.beforeAll(async () => {
            TestUtils.setPermanentEnvironment('userMode', 'organization');
            TestUtils.setPermanentEnvironment('singleOrganization', undefined);
            organization = await new OrganizationFactory({
                packages: [STPackageBundle.Webshops, STPackageBundle.Members],
            }).create();
            await STPackageService.updateOrganizationPackages(organization.id);
            await organization.refresh();
            await createVerifyEmailTemplates();
        });

        test.afterAll(async () => {
            await WorkerData.resetDatabase();
        });

        test.describe('dashboard domain', () => {
            defineCommonScenarios(() => ({
                domain,
                scope: organization,
                uriOrganization: organization,
                userOrganization: organization,
                loginUrl: domain + '/leden/' + organization.uri,
                memberPortalUrl: domain + '/nl-BE/leden/' + organization.uri + '/start',
                // Users without permissions get a link to the registration domain
                emailedLinkMemberPortalUrl: WorkerData.urls.registration(organization.uri) + '/nl-BE/leden/start',
            }));
        });

        test.describe('registration domain', () => {
            defineCommonScenarios(() => ({
                domain: WorkerData.urls.registration(organization.uri),
                scope: organization,
                uriOrganization: null,
                userOrganization: organization,
                loginUrl: WorkerData.urls.registration(organization.uri) + '/leden',
                memberPortalUrl: WorkerData.urls.registration(organization.uri) + '/nl-BE/leden/start',
            }));
        });

        test('opening the link in the verification email as an administrator on the dashboard', async ({ page }) => {
            const email = randomEmail('verify-admin-link');
            const user = await new UserFactory({
                organization,
                email,
                password: PASSWORD,
                verified: false,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            await page.goto(domain + '/beheerders/' + organization.uri);
            await loginViaUI(page, { email, password: PASSWORD });
            await expectVerifyEmailView(page);

            await page.goto(await getEmailedVerifyEmailUrl(email));

            await expectVerifiedToast(page);
            await page.locator('.account-switcher').waitFor({ timeout: 20_000 });
            await expect(page.getByTestId('app-name')).toContainText(organization.name);
            await expectUserVerified(user.id);
        });

        test('changing the email address as a platform administrator on the dashboard', async ({ page }) => {
            const email = randomEmail('verify-platform-admin');
            const newEmail = randomEmail('verify-platform-admin-changed');
            const user = await new UserFactory({
                email,
                password: PASSWORD,
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            await loginAs({ page, user });
            await page.goto(domain + '/beheerders/' + organization.uri);

            await test.step('Change the email address in the account settings', async () => {
                await page.locator('.account-switcher').click({ timeout: 20_000 });
                const accountView = page.locator('#account-view');
                await expect(accountView).toBeVisible({ timeout: 20_000 });
                await accountView.getByTestId('email-input').fill(newEmail);
                await accountView.locator('#submit').click();
            });

            await expect(page.getByTestId('centered-message')).toContainText(newEmail);
            await page.getByTestId('centered-message-button').click();

            // Platform users are not scoped to an organization: the link is unscoped too
            const url = await getEmailedVerifyEmailUrl(newEmail);
            expect(new URL(url).pathname).toBe('/nl-BE/verify-email');

            await page.goto(url);
            await expectVerifiedToast(page);
            expect((await User.getByID(user.id))?.email).toBe(newEmail);
        });

        test('the continue button asks for the full code when it is incomplete', async ({ page }) => {
            const email = randomEmail('verify-incomplete');
            const { user, token } = await createUnverifiedUser({ organization, email });

            const verifyRequests: string[] = [];
            page.on('request', (request) => {
                if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/verify-email')) {
                    verifyRequests.push(request.url());
                }
            });

            await page.goto(buildVerifyEmailUrl({ domain, uriOrganization: organization, token, email }));
            await expectVerifyEmailView(page);

            await fillCode(page, '123');
            await page.locator(VERIFY_EMAIL_VIEW).getByTestId('save-button').click();

            await expect(page.locator(VERIFY_EMAIL_VIEW).locator('.st-errors-default')).toContainText('volledige code');
            expect(verifyRequests).toEqual([]);
            expect((await User.getByID(user.id))?.verified).toBe(false);
        });

        test('the continue button submits the code again after the automatic submit failed', async ({ page }) => {
            const email = randomEmail('verify-retry');
            const { user, token, code } = await createUnverifiedUser({ organization, email });

            await page.goto(buildVerifyEmailUrl({ domain, uriOrganization: organization, token, email }));
            await expectVerifyEmailView(page);

            const isVerifyRequest = (url: URL) => url.pathname.endsWith('/verify-email');
            await page.route(isVerifyRequest, route => route.fulfill({
                status: 400,
                contentType: 'application/json',
                body: JSON.stringify({ errors: [{ id: 'test', code: 'temporary_failure', message: 'Temporary failure', human: 'Tijdelijke fout' }] }),
            }));
            await fillCode(page, code);
            await expect(page.locator(VERIFY_EMAIL_VIEW).locator('.st-errors-default')).toContainText('Tijdelijke fout');
            await page.unroute(isVerifyRequest);

            await page.locator(VERIFY_EMAIL_VIEW).getByTestId('save-button').click();

            await expectVerifiedToast(page);
            await expectUserVerified(user.id);
        });

        test('after signing up a new organization', async ({ page }) => {
            const name = 'Vereniging ' + Math.floor(Math.random() * 1_000_000);
            const email = randomEmail('verify-new-org');

            await signupNewOrganizationViaUI(page, { name, email, password: PASSWORD });

            await expectVerifyEmailView(page);

            const newOrganization = await Organization.select().where('name', name).first(true);
            const verificationCode = await getVerificationCode(email);
            await expectVerifyEmailViewWithToken(page, verificationCode.token);

            await expectVerifyEmailUrl(page, { uriOrganization: newOrganization, token: verificationCode.token, email });

            await fillCode(page, verificationCode.code);
            await expectVerifiedToast(page);

            // The user is the full admin of the new organization: the auto app redirects to
            // the dashboard, which starts with the onboarding flow
            await page.locator('.account-switcher').waitFor({ timeout: 20_000 });
            await expect(page.getByTestId('app-name')).toContainText(name);
            await new OnboardingScenario({ page }).assertStartOnboardingPage();

            await expectUserVerified(verificationCode.userId);
        });
    });

    test.describe('Platform mode', () => {
        // In platform mode the verify email route is unscoped.
        test.beforeAll(async () => {
            TestUtils.setPermanentEnvironment('userMode', 'platform');
            TestUtils.setPermanentEnvironment('singleOrganization', undefined);
            await createVerifyEmailTemplates();
        });

        test.afterAll(async () => {
            await WorkerData.resetDatabase();
        });

        defineCommonScenarios(() => ({
            domain,
            scope: null,
            uriOrganization: null,
            userOrganization: undefined,
            loginUrl: domain,
            memberPortalUrl: domain + '/nl-BE/leden/start',
        }));
    });

    test.describe('Single organization mode', () => {
        let organization: Organization;

        test.beforeAll(async () => {
            TestUtils.setPermanentEnvironment('userMode', 'platform');
            organization = await new OrganizationFactory({}).create();
            TestUtils.setPermanentEnvironment('singleOrganization', organization.id);
            await createVerifyEmailTemplates();
        });

        test.afterAll(async () => {
            await WorkerData.resetDatabase();
        });

        defineCommonScenarios(() => ({
            domain,
            scope: organization,
            // The verify email url does not contain the organization uri: the scope is
            // resolved from the singleOrganization environment
            uriOrganization: null,
            userOrganization: undefined,
            loginUrl: domain + '/leden',
            memberPortalUrl: domain + '/nl-BE/leden/start',
        }));
    });
});
