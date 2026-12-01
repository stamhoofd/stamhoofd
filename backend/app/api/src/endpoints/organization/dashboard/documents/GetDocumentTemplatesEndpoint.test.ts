import { Request } from '@stamhoofd/node-endpoints';
import { DocumentTemplateFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { DocumentStatus, LimitedFilteredRequest, Permissions } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { GetDocumentTemplatesEndpoint } from './GetDocumentTemplatesEndpoint.js';

const endpoint = new GetDocumentTemplatesEndpoint();

describe('Endpoint.GetDocumentTemplatesEndpoint', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    /**
     * The dashboard hides deleted templates with a filter the admin can remove
     */
    test('Templates can be filtered on whether they are deleted', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);

        const kept = await new DocumentTemplateFactory({
            organizationId: organization.id,
            groups: [],
            status: DocumentStatus.Published,
        }).create();
        const deleted = await new DocumentTemplateFactory({
            organizationId: organization.id,
            groups: [],
            status: DocumentStatus.Published,
        }).create();
        deleted.deletedAt = new Date();
        await deleted.save();

        const getIds = async (filter: StamhoofdFilter) => {
            const response = await testServer.test(
                endpoint,
                Request.get({
                    path: '/organization/document-templates',
                    host: organization.getApiHost(),
                    query: new LimitedFilteredRequest({ filter, limit: 10, sort: [] }),
                    headers: { authorization: 'Bearer ' + token.accessToken },
                }),
            );
            return response.body.results.map((t) => t.id);
        };

        expect(await getIds({ $not: { deletedAt: { $neq: null } } })).toEqual([kept.id]);
        expect(await getIds({ deletedAt: { $neq: null } })).toEqual([deleted.id]);
    });
});
