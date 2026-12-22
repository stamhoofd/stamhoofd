// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { JudicialRecordEmailService } from '@stamhoofd/backend/services/judicial-record/JudicialRecordEmailService';
import { I18n } from '@stamhoofd/backend-i18n/I18n';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Member, Organization, User } from '@stamhoofd/models';
import { MemberFactory, MemberResponsibilityRecordFactory, OrganizationFactory, Platform, PlatformResponsibilityFactory, UserFactory } from '@stamhoofd/models';
import { judicialRecordFeatureFlag, MemberResponsibility, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/index.js';

const PASSWORD = 'testAbc123456';

for (const userMode of ['platform', 'organization'] as const) {
    test.describe(`Judicial record email in ${userMode} mode @judicial-record-email`, () => {
        test.beforeAll(() => {
            TestUtils.setPermanentEnvironment('userMode', userMode);
        });

        test.afterEach(async () => {
            await WorkerData.resetDatabase();
        });

        /** Turns the feature on where this mode does, with a function that asks for an extract. */
        async function createResponsibility(organization: Organization): Promise<MemberResponsibility> {
            if (userMode === 'organization') {
                const responsibility = MemberResponsibility.create({ name: 'Leiding', judicialRecordMinimumAge: 18 });
                await organization.refresh();
                organization.privateMeta.featureFlags.push(judicialRecordFeatureFlag);
                organization.privateMeta.responsibilities.push(responsibility);
                await organization.save();
                return responsibility;
            }

            const platform = await Platform.getForEditing();
            platform.config.featureFlags.push(judicialRecordFeatureFlag);
            await platform.save();
            return await new PlatformResponsibilityFactory({ judicialRecordMinimumAge: 18 }).create();
        }

        async function seedScenario(): Promise<{ organization: Organization | null; user: User; member: Member }> {
            const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
            await STPackageService.updateOrganizationPackages(organization.id);
            const responsibility = await createResponsibility(organization);
            const scope = userMode === 'organization' ? organization : undefined;

            const user = await new UserFactory({
                organization: scope,
                firstName: 'Nora',
                lastName: 'Peeters',
                email: `judicial-record-email-${WorkerData.id}-${Date.now()}@example.com`,
                password: PASSWORD,
            }).create();
            const member = await new MemberFactory({
                organization: scope,
                user,
                firstName: 'Nora',
                lastName: 'Peeters',
                birthDay: { year: 1990, month: 1, day: 1 },
            }).create();
            await new MemberResponsibilityRecordFactory({
                member,
                responsibility,
                organizationId: organization.id,
            }).create();

            return { organization: scope ?? null, user, member };
        }

        function getUploadUrl({ organization, member }: { organization: Organization | null; member: Member }) {
            return JudicialRecordEmailService.getUploadUrl(member.id, organization, new I18n(Language.Dutch, Country.Belgium));
        }

        async function expectUploadFlow(page: Page) {
            await expect(page.getByTestId('judicial-record-consent').filter({ visible: true })).toBeVisible({ timeout: 20_000 });
        }

        test('the link opens the upload flow when signed in', async ({ page }) => {
            const scenario = await seedScenario();
            const token = await SessionService.createSession(scenario.user);
            await page.addInitScript(([key, value]) => {
                window.localStorage.setItem(key, value);
            }, [`token-${scenario.organization?.id ?? 'platform'}`, JSON.stringify(new TokenStruct(token).encode({ version: Version }))]);

            await page.goto(getUploadUrl(scenario));
            await expectUploadFlow(page);
        });

        test('the link opens the upload flow after signing in', async ({ page }) => {
            const scenario = await seedScenario();

            await page.goto(getUploadUrl(scenario));
            const openLogin = page.getByTestId('open-login-button');
            const login = page.getByTestId('login-view');
            await expect(openLogin.or(login).first()).toBeVisible({ timeout: 20_000 });
            if (await openLogin.isVisible()) {
                await openLogin.click();
            }
            await login.getByTestId('email-input').fill(scenario.user.email);
            await login.getByTestId('password-input').fill(PASSWORD);
            await login.getByTestId('login-button').click();

            await expectUploadFlow(page);
        });
    });
}
