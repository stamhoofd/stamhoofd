import type { Organization, OrganizationRegistrationPeriod } from '@stamhoofd/models';
import {
    OrganizationFactory,
    OrganizationRegistrationPeriodFactory,
    RegistrationPeriodFactory,
} from '@stamhoofd/models';
import {
    MemberResponsibility,
    Platform as PlatformStruct,
    PlatformConfig,
    RegistrationPeriod as RegistrationPeriodStruct,
    responsibilityPermissionsStepFeatureFlag,
    SetupStepType,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { SetupStepUpdater } from './SetupStepUpdater.js';

describe('SetupStepUpdater responsibility permissions', () => {
    let organization: Organization;
    let organizationRegistrationPeriod: OrganizationRegistrationPeriod;

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const period = await new RegistrationPeriodFactory({}).create();
        organization = await new OrganizationFactory({ period, tags: ['local'] }).create();
        organizationRegistrationPeriod = await new OrganizationRegistrationPeriodFactory({
            organization,
            period,
        }).create();
    });

    async function updateStep({
        featureFlags = [responsibilityPermissionsStepFeatureFlag],
        responsibility = {},
    }: {
        featureFlags?: string[];
        responsibility?: { organizationBased?: boolean; organizationTagIds?: string[] | null };
    } = {}) {
        const platform = PlatformStruct.create({
            period: RegistrationPeriodStruct.create({ id: organization.periodId }),
            config: PlatformConfig.create({
                featureFlags,
                responsibilities: [MemberResponsibility.create(responsibility)],
            }),
        });
        await SetupStepUpdater.updateForOrganization(organization, {
            platform,
            organizationRegistrationPeriod,
            types: [SetupStepType.ResponsibilityPermissions],
        });
        return organizationRegistrationPeriod.setupSteps.get(
            SetupStepType.ResponsibilityPermissions,
        );
    }

    test('Organizations only get the step while the platform enables it', async () => {
        expect(await updateStep({ featureFlags: [] })).toBeUndefined();

        const step = await updateStep();
        expect(step?.isDone).toBe(true);
        expect(step?.isReviewed).toBe(false);

        expect(await updateStep({ featureFlags: [] })).toBeUndefined();
    });

    test('A confirmed step stays confirmed when the steps are recalculated', async () => {
        await updateStep();
        organizationRegistrationPeriod.setupSteps.markReviewed(
            SetupStepType.ResponsibilityPermissions,
            { userId: 'user', userName: 'User' },
        );

        expect((await updateStep())?.isComplete).toBe(true);
    });

    test.each([
        ['matching tags', { organizationTagIds: ['local'] }, true],
        ['other tags', { organizationTagIds: ['regional'] }, false],
        ['only national responsibilities', { organizationBased: false }, false],
    ])(
        'The step depends on the responsibilities of the organization: %s',
        async (_, responsibility, hasStep) => {
            expect((await updateStep({ responsibility })) !== undefined).toBe(hasStep);
        },
    );
});
