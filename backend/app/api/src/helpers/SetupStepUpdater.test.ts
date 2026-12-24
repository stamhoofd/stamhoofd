import type { Organization, OrganizationRegistrationPeriod } from '@stamhoofd/models';
import {
    OrganizationFactory,
    OrganizationRegistrationPeriodFactory,
    RegistrationPeriodFactory,
} from '@stamhoofd/models';
import {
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
        organization = await new OrganizationFactory({ period }).create();
        organizationRegistrationPeriod = await new OrganizationRegistrationPeriodFactory({
            organization,
            period,
        }).create();
    });

    async function updateStep(featureFlags = [responsibilityPermissionsStepFeatureFlag]) {
        const platform = PlatformStruct.create({
            period: RegistrationPeriodStruct.create({ id: organization.periodId }),
            config: PlatformConfig.create({ featureFlags }),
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
        expect(await updateStep([])).toBeUndefined();

        const step = await updateStep();
        expect(step?.isDone).toBe(true);
        expect(step?.isReviewed).toBe(false);

        expect(await updateStep([])).toBeUndefined();
    });

    test('A confirmed step stays confirmed when the steps are recalculated', async () => {
        await updateStep();
        organizationRegistrationPeriod.setupSteps.markReviewed(
            SetupStepType.ResponsibilityPermissions,
            { userId: 'user', userName: 'User' },
        );

        expect((await updateStep())?.isComplete).toBe(true);
    });
});
