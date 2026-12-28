import { TestUtils } from '@stamhoofd/test-utils';
import { judicialRecordFeatureFlag } from '../helpers/judicialRecordFeature.js';
import { Organization } from '../Organization.js';
import { OrganizationMetaData } from '../OrganizationMetaData.js';
import { OrganizationPrivateMetaData } from '../OrganizationPrivateMetaData.js';
import { UmbrellaOrganization } from '../UmbrellaOrganization.js';
import { EmailTemplate, EmailTemplateType } from './EmailTemplate.js';

describe('EmailTemplate.allowOrganizationLevel', () => {
    test.each([
        { umbrellaOrganization: null, expected: true },
        { umbrellaOrganization: UmbrellaOrganization.ChiroNationaal, expected: true },
        { umbrellaOrganization: UmbrellaOrganization.KSA, expected: false },
    ])(
        'the judicial record templates of a group of $umbrellaOrganization that turned the feature on: $expected',
        ({ umbrellaOrganization, expected }) => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = Organization.create({
                meta: OrganizationMetaData.create({ umbrellaOrganization }),
                privateMeta: OrganizationPrivateMetaData.create({
                    featureFlags: [judicialRecordFeatureFlag],
                }),
            });

            for (const type of [
                EmailTemplateType.JudicialRecordRequired,
                EmailTemplateType.JudicialRecordReminder,
                EmailTemplateType.JudicialRecordRejected,
            ]) {
                expect(
                    EmailTemplate.allowOrganizationLevel(type, organization, {
                        membershipOrganizationId: null,
                    }),
                ).toBe(expected);
            }
        },
    );
});
