import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, RegistrationPeriod, Token } from '@stamhoofd/models';
import {
    EmailTemplate,
    GroupFactory,
    OrganizationFactory,
    Platform,
    RegistrationPeriodFactory,
    UserFactory,
} from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    EmailTemplateType,
    PermissionRoleDetailed,
    Permissions,
    PermissionsResourceKey,
    ResourcePermissions,
    Version,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { initPlatformAdmin } from '../../../../../tests/init/initPlatformAdmin.js';
import { GetEmailTemplatesEndpoint } from './GetEmailTemplatesEndpoint.js';
import { SessionService } from '../../../../services/SessionService.js';

const baseUrl = `/v${Version}/email-templates`;

describe('Endpoint.GetEmailTemplatesEndpoint', () => {
    const endpoint = new GetEmailTemplatesEndpoint();
    let period: RegistrationPeriod;

    const getEmailTemplates = async ({
        token,
        organization = undefined,
        types = null,
        groupIds = null,
        webshopId = null,
    }: {
        token: Token;
        organization?: Organization;
        types?: EmailTemplateType[] | null;
        groupIds?: string[] | null;
        webshopId?: string | null;
    }) => {
        const request = Request.buildJson('GET', baseUrl, organization?.getApiHost());

        request.query = {
            types,
            groupIds,
            webshopId,
        };

        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(endpoint, request);
    };

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    beforeAll(async () => {
        period = await new RegistrationPeriodFactory({
            startDate: new Date(2023, 0, 1),
            endDate: new Date(2023, 11, 31),
        }).create();
    });

    test('User with platform role who has full permission for all organizations should see templates for organizations', async () => {
        const role = PermissionRoleDetailed.create({
            name: 'Beroepsmedewerker',
            resources: new Map([
                [
                    PermissionsResourceType.OrganizationTags,
                    new Map([
                        [
                            PermissionsResourceKey.All,
                            ResourcePermissions.create({
                                level: PermissionLevel.Full,
                            }),
                        ],
                    ]),
                ],
            ]),
        });

        const globalPermissions = Permissions.create({
            level: PermissionLevel.None,
            roles: [role],
        });

        const platform = await Platform.getForEditing();
        platform.privateConfig.roles.push(role);
        await platform.save();

        const user = await new UserFactory({
            globalPermissions,
        }).create();

        const organization = await new OrganizationFactory({ period }).create();
        const group = await new GroupFactory({ organization }).create();

        const token = await SessionService.createSession(user);

        const template = new EmailTemplate();
        template.subject = 'test template 1';
        template.type = EmailTemplateType.RegistrationConfirmation;
        template.json = {};
        template.html = 'html test';
        template.text = 'text test';
        template.organizationId = organization.id;
        template.groupId = group.id;
        await template.save();

        const response = await getEmailTemplates({
            token,
            types: [EmailTemplateType.RegistrationConfirmation],
            groupIds: [group.id],
        });

        expect(response.body).toBeDefined();
        expect(response.body).toHaveLength(1);
    });

    test('Saved templates with groupIds should not throw SQL syntax error', async () => {
        const organization = await new OrganizationFactory({ period }).create();
        const group = await new GroupFactory({ organization }).create();

        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
        }).create();

        const token = await SessionService.createSession(user);

        const template = new EmailTemplate();
        template.subject = 'saved template';
        template.type = EmailTemplateType.SavedMembersEmail;
        template.json = {};
        template.html = 'html test';
        template.text = 'text test';
        template.organizationId = organization.id;
        template.groupId = group.id;
        await template.save();

        const response = await getEmailTemplates({
            token,
            organization,
            types: [EmailTemplateType.SavedMembersEmail],
            groupIds: [group.id],
        });

        expect(response.body).toBeDefined();
        expect(response.body).toHaveLength(1);
    });

    test('Platform event notification templates are only available when the platform has event notifications enabled', async () => {
        const { adminToken } = await initPlatformAdmin();

        const template = new EmailTemplate();
        template.subject = 'event notification accepted';
        template.type = EmailTemplateType.EventNotificationAccepted;
        template.json = {};
        template.html = 'html test';
        template.text = 'text test';
        template.organizationId = null;
        await template.save();

        await expect(
            getEmailTemplates({
                token: adminToken,
                types: [EmailTemplateType.EventNotificationAccepted],
            }),
        ).rejects.toThrow(STExpect.simpleError({ code: 'empty_types' }));

        const platform = await Platform.getForEditing();
        platform.config.featureFlags = [...platform.config.featureFlags, 'event-notifications'];
        await platform.save();

        try {
            const response = await getEmailTemplates({
                token: adminToken,
                types: [EmailTemplateType.EventNotificationAccepted],
            });
            expect(response.body.map((t) => t.id)).toContain(template.id);
        } finally {
            const editing = await Platform.getForEditing();
            editing.config.featureFlags = editing.config.featureFlags.filter(
                (f) => f !== 'event-notifications',
            );
            await editing.save();
        }
    });
});
