// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { Organization, User } from '@stamhoofd/models';
import {
    EventFactory,
    OrganizationFactory,
    Token,
    UserFactory,
} from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    EventMeta,
    Permissions,
    RichText,
} from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { DashboardTab, WorkerData } from '../helpers/index.js';

/**
 * The event description is rich text stored as HTML. The API sanitizes it on write,
 * and the v-rich-text-html directive only renders allowlisted elements (the dashboard
 * EventOverview and the public member-portal EventView share this render path).
 *
 * Our last line of defense is the Content-Security-Policy in the web-app's
 * index.html: `script-src 'self' 'sha256-...'` (no 'unsafe-inline'). It blocks
 * inline event handlers such as `<img onerror>`, so even a payload that would
 * reach the DOM never executes.
 *
 * This test injects such a payload straight into the database (bypassing the
 * sanitizer of the API), opens the event in the dashboard, and verifies:
 *  - the safe part of the description is shown, the payload is not rendered
 *  - the same payload inserted into the DOM as raw HTML is blocked by the CSP
 *  - the inline handler never executes (the marker flag stays false)
 */
test.describe('Stored XSS in event description is not rendered and blocked by CSP @xss', () => {
    const password = 'testAbc123456';

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function seedEventWithXss(options: { seedId: string }) {
        TestUtils.setPermanentEnvironment('userMode', 'platform');

        const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
        const runId = `${WorkerData.id}-${options.seedId}-${uniqueId}`;
        const organizationUri = `xss-organization-${runId}`;
        const email = `xss-${runId}@test.be`;
        const marker = `xss-${runId}`;
        const descriptionText = `Safe description ${marker}`;

        // A realistic stored-XSS payload: an image whose load fails, triggering an
        // inline onerror handler. Rendered without CSP this handler would run arbitrary JS.
        const descriptionHtml = `<p>${descriptionText}</p>`
            + `<img src="/missing-${marker}.png" onerror="window.__xssExecuted = true; document.title = 'XSS-EXECUTED';">`;

        const organization: Organization = await new OrganizationFactory({
            name: `XSS Organization ${runId}`,
            uri: organizationUri,
        }).create();

        const user: User = await new UserFactory({
            firstName: 'John',
            lastName: 'Doe',
            email,
            password,
            organization,
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        await SessionService.createSession(user);

        const startDate = new Date();
        startDate.setDate(startDate.getDate() + 1);
        startDate.setHours(10, 0, 0, 0);

        const endDate = new Date(startDate);
        endDate.setHours(12, 0, 0, 0);

        const eventName = `XSS event ${runId}`;

        await new EventFactory({
            organization,
            name: eventName,
            startDate,
            endDate,
            meta: EventMeta.create({
                visible: true,
                description: TranslatedRichText.create(RichText.create({
                    html: descriptionHtml,
                    text: descriptionText,
                })),
            }),
        }).create();

        return { organizationUri, email, eventName, descriptionText, descriptionHtml, marker };
    }

    test('injected inline event handler is not rendered, and is blocked by the CSP when inserted as raw HTML', async ({ page, pages }) => {
        const scenario = await seedEventWithXss({ seedId: 'event-description' });

        // Capture CSP violations reported to the console (a stable, engine-level
        // signal that the browser refused to run something because of the policy).
        const cspConsoleMessages: string[] = [];
        page.on('console', (msg) => {
            if (/content security policy/i.test(msg.text()) && /script-src/i.test(msg.text())) {
                cspConsoleMessages.push(msg.text());
            }
        });

        // Record the DOM securitypolicyviolation events and the XSS marker before
        // any page script runs. addInitScript re-runs on every full navigation, so
        // the listener is guaranteed to be in place when the description renders.
        await page.addInitScript(() => {
            (window as unknown as { __xssExecuted: boolean }).__xssExecuted = false;
            const violations: { violatedDirective: string; effectiveDirective: string; blockedURI: string }[] = [];
            (window as unknown as { __cspViolations: typeof violations }).__cspViolations = violations;
            document.addEventListener('securitypolicyviolation', (event) => {
                violations.push({
                    violatedDirective: event.violatedDirective,
                    effectiveDirective: (event as SecurityPolicyViolationEvent & { effectiveDirective?: string }).effectiveDirective ?? '',
                    blockedURI: event.blockedURI,
                });
            });
        });

        await pages.dashboard.login({
            organizationUri: scenario.organizationUri,
            email: scenario.email,
            password,
        });

        await pages.dashboard.openTab(DashboardTab.Events);
        await expect(page.locator('#settings-view')).toBeVisible();

        // Open the event so its description is rendered.
        await page.locator('#settings-view .st-list-item:visible h3 span')
            .filter({ hasText: scenario.eventName })
            .click();

        const overview = page.locator('.event-overview:visible');
        await expect(overview).toBeVisible();

        // The safe text is shown, the malicious <img onerror> element is not rendered.
        await expect(overview.locator('.description')).toContainText(scenario.descriptionText);
        await expect(overview.locator('.description img')).toHaveCount(0);
        await expect(overview.locator('.description [onerror]')).toHaveCount(0);

        // Insert the payload as raw HTML, like a render path without sanitizing would do.
        // Only violations from this point on count as proof.
        cspConsoleMessages.length = 0;
        await page.evaluate((html) => {
            (window as unknown as { __cspViolations: unknown[] }).__cspViolations.length = 0;
            const container = document.createElement('div');
            document.body.appendChild(container);
            // eslint-disable-next-line no-unsanitized/property -- The test checks that the CSP blocks this payload.
            container.innerHTML = html;
        }, scenario.descriptionHtml);
        await expect(page.locator(`img[src*="missing-${scenario.marker}"]`)).toHaveCount(1);

        // The browser tried to run the inline handler and the CSP blocked it. Accept
        // either the DOM script-src violation event or the console violation as proof.
        await expect.poll(async () => {
            const domViolation = await page.evaluate(() => {
                const violations = (window as unknown as { __cspViolations: { violatedDirective: string; effectiveDirective: string }[] }).__cspViolations;
                return violations.some(v => v.violatedDirective.startsWith('script-src') || v.effectiveDirective.startsWith('script-src'));
            });
            return domViolation || cspConsoleMessages.length > 0;
        }, { message: 'Expected a CSP violation for the blocked inline event handler' }).toBe(true);

        // The injected code never ran.
        expect(await page.evaluate(() => (window as unknown as { __xssExecuted: boolean }).__xssExecuted)).toBe(false);
    });
});
