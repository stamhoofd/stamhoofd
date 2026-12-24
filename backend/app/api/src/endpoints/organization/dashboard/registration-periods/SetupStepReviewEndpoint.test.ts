import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import {
    OrganizationFactory,
    OrganizationRegistrationPeriod,
    OrganizationRegistrationPeriodFactory,
    RegistrationPeriodFactory,
    UserFactory,
} from '@stamhoofd/models';
import { Permissions, SetupStepType, Version } from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { SetupStepReviewEndpoint } from './SetupStepReviewEndpoint.js';

describe('Endpoint.SetupStepReview', () => {
    const endpoint = new SetupStepReviewEndpoint();
    const type = SetupStepType.ResponsibilityPermissions;
    let organization: Organization;
    let organizationPeriod: OrganizationRegistrationPeriod;

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const period = await new RegistrationPeriodFactory({}).create();
        organization = await new OrganizationFactory({ period }).create();
        organizationPeriod = await new OrganizationRegistrationPeriodFactory({
            organization,
            period,
        }).create();
        organizationPeriod.setupSteps.update(type, { finishedSteps: 0, totalSteps: 0 });
        await organizationPeriod.save();
    });

    async function review(
        level: PermissionLevel,
        isReviewed: boolean,
        userOrganization = organization,
    ) {
        const user = await new UserFactory({
            organization: userOrganization,
            permissions: Permissions.create({ level }),
        }).create();
        const token = await SessionService.createSession(user);
        const request = Request.buildJson(
            'POST',
            `/v${Version}/organization/registration-period/${organizationPeriod.id}/setup-steps/review`,
            userOrganization.getApiHost(),
            { type, isReviewed },
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        await testServer.test(endpoint, request);
    }

    async function isReviewed() {
        const saved = await OrganizationRegistrationPeriod.getByID(organizationPeriod.id);
        return saved!.setupSteps.get(type)!.isReviewed;
    }

    test('A full admin can confirm a step and undo it', async () => {
        await review(PermissionLevel.Full, true);
        expect(await isReviewed()).toBe(true);

        await review(PermissionLevel.Full, false);
        expect(await isReviewed()).toBe(false);
    });

    test('A full admin of another organization cannot confirm a step', async () => {
        const otherOrganization = await new OrganizationFactory({}).create();

        await expect(review(PermissionLevel.Full, true, otherOrganization)).rejects.toThrow(
            STExpect.simpleError({ code: 'not_found' }),
        );
        expect(await isReviewed()).toBe(false);
    });

    test('An admin without full access cannot confirm a step', async () => {
        await expect(review(PermissionLevel.Write, true)).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
        expect(await isReviewed()).toBe(false);
    });
});
