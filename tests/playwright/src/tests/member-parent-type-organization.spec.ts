// test should always be imported first
import { test, setup } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization, User } from '@stamhoofd/models';
import { GroupFactory, Member, MemberFactory, OrganizationFactory, RegistrationFactory, RegistrationPeriod, UserFactory } from '@stamhoofd/models';
import { Address, MemberDetails, OrganizationMetaData, OrganizationRecordsConfiguration, OrganizationType, Parent, ParentType, PropertyFilter, STPackageBundle, TranslatedString } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { WorkerData } from '../helpers/index.js';

const PORTAL_PASSWORD = 'testAbc123456';

type Scenario = {
    organization: Organization;
    portalUser: User;
    memberA: Member;
    memberB: Member;
    parentId: string;
    parentName: string;
};

test.describe('Parent type per family member (organization mode) @parent-type', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async ({ page }, testInfo) => {
        if (testInfo.status === testInfo.expectedStatus) {
            await page.close();
        }
        await WorkerData.resetDatabase();
    });

    /** Two siblings that share one parent (same id), with a parent type per sibling */
    async function seedScenario(types: { memberA: ParentType; memberB: ParentType }): Promise<Scenario> {
        const runId = `${WorkerData.id}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;

        const organization = await new OrganizationFactory({
            name: `Parent Type Organization ${runId}`,
            uri: `parent-type-${runId}`,
            packages: [STPackageBundle.Members],
            meta: OrganizationMetaData.create({
                type: OrganizationType.Youth,
                umbrellaOrganization: null,
                defaultEndDate: new Date(),
                defaultStartDate: new Date(),
                defaultPrices: [],
                recordsConfiguration: OrganizationRecordsConfiguration.create({
                    parents: PropertyFilter.createDefault(),
                    birthDay: PropertyFilter.createDefault(),
                }),
            }),
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);

        const period = await RegistrationPeriod.getByID(organization.periodId);
        if (!period) {
            throw new Error('Missing registration period for organization');
        }

        const group = await new GroupFactory({
            organization,
            period,
            name: new TranslatedString('Kapoenen'),
        }).create();

        const parentName = `Ouder-${runId}`;

        // The member portal requires a phone, email and address on every parent
        const parent = Parent.create({
            firstName: parentName,
            lastName: 'Doe',
            email: `ouder-${runId}@example.com`,
            phone: '+32470123456',
            address: Address.create({
                street: 'Teststraat',
                number: '1',
                postalCode: '9000',
                city: 'Gent',
                country: Country.Belgium,
            }),
        });

        // Both members share a user, so they are one family
        const portalUser = await new UserFactory({
            organization,
            email: `portal-${runId}@example.com`,
            password: PORTAL_PASSWORD,
        }).create();

        const buildMember = async (firstName: string, type: ParentType) => {
            const memberParent = parent.clone();
            memberParent.type = type;

            const member = await new MemberFactory({
                organization,
                user: portalUser,
                details: MemberDetails.create({
                    firstName,
                    lastName: 'Doe',
                    birthDay: new Date(2015, 3, 20),
                    parents: [memberParent],
                }),
            }).create();
            await new RegistrationFactory({ member, group }).create();
            return member;
        };

        const memberA = await buildMember(`Anna-${runId}`, types.memberA);
        const memberB = await buildMember(`Bram-${runId}`, types.memberB);

        return { organization, portalUser, memberA, memberB, parentId: parent.id, parentName };
    }

    async function loginToPortal({ page, scenario }: { page: Page; scenario: Scenario }) {
        await page.goto(WorkerData.urls.registration(scenario.organization.uri) + '/leden');
        await page.getByTestId('open-login-button').click();
        await page.getByTestId('email-input').fill(scenario.portalUser.email);
        await page.getByTestId('password-input').fill(PORTAL_PASSWORD);
        await page.getByTestId('login-button').click();
        await expect(page.getByTestId('members-start-view')).toBeVisible({ timeout: 30_000 });
    }

    /** Opens the parent from 'Gegevens nakijken', which edits the parent for the whole family */
    async function openParentFromCheckData({ page, scenario }: { page: Page; scenario: Scenario }) {
        await page.getByTestId('check-data-button').click();

        const row = page.getByTestId('check-data-parent-row').filter({ hasText: scenario.parentName });
        await expect(row).toBeVisible({ timeout: 30_000 });
        await row.click();

        const parentView = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { level: 1, name: new RegExp(scenario.parentName) }) });
        await expect(parentView).toBeVisible();
        return parentView;
    }

    async function readParentType(memberId: string, parentId: string) {
        const member = await Member.getByID(memberId);
        return member!.details.parents.find(p => p.id === parentId)?.type;
    }

    test('the type can be changed for the whole family when every member has the same type', async ({ page }) => {
        test.setTimeout(120_000);
        const scenario = await seedScenario({ memberA: ParentType.Mother, memberB: ParentType.Mother });

        await loginToPortal({ page, scenario });
        const parentView = await openParentFromCheckData({ page, scenario });

        const typeInput = parentView.getByTestId('parent-type-input');
        await expect(typeInput).toBeVisible();
        await typeInput.selectOption(ParentType.Stepmother);

        await parentView.getByTestId('save-button').first().click();
        await expect(parentView).toBeHidden({ timeout: 20_000 });

        await expect.poll(() => readParentType(scenario.memberA.id, scenario.parentId)).toBe(ParentType.Stepmother);
        await expect.poll(() => readParentType(scenario.memberB.id, scenario.parentId)).toBe(ParentType.Stepmother);
    });

    test('the type of each member is kept when it differs between members', async ({ page }) => {
        test.setTimeout(120_000);
        const scenario = await seedScenario({ memberA: ParentType.Mother, memberB: ParentType.Stepmother });

        await loginToPortal({ page, scenario });
        const parentView = await openParentFromCheckData({ page, scenario });

        // The type is not shared, so it cannot be changed for the whole family
        await expect(parentView.getByTestId('parent-type-input')).toHaveCount(0);
        await expect(parentView.getByTestId('parent-type-differs')).toBeVisible();

        // Other data is still changed for every member
        await parentView.getByTestId('phone-input').fill('+32470999999');
        await parentView.getByTestId('save-button').first().click();
        await expect(parentView).toBeHidden({ timeout: 20_000 });

        const readPhone = async (memberId: string) => (await Member.getByID(memberId))!.details.parents.find(p => p.id === scenario.parentId)?.phone?.replace(/\s/g, '');
        await expect.poll(() => readPhone(scenario.memberA.id)).toBe('+32470999999');
        await expect.poll(() => readPhone(scenario.memberB.id)).toBe('+32470999999');

        expect(await readParentType(scenario.memberA.id, scenario.parentId)).toBe(ParentType.Mother);
        expect(await readParentType(scenario.memberB.id, scenario.parentId)).toBe(ParentType.Stepmother);
    });
});
