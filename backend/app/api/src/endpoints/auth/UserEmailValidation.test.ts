import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import {
    Address,
    CreateOrganization,
    NewUser,
    Organization as OrganizationStruct,
    User as UserStruct,
    Version,
} from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';

import { testServer } from '../../../tests/helpers/TestServer.js';
import { CreateOrganizationEndpoint } from '../global/organizations/CreateOrganizationEndpoint.js';
import { CreateAdminEndpoint } from './CreateAdminEndpoint.js';
import { PatchUserEndpoint } from './PatchUserEndpoint.js';
import { SignupEndpoint } from './SignupEndpoint.js';

/**
 * User does not validate its email address, so every endpoint where a client sets one has to decode a NewUser.
 */
describe('User email validation', () => {
    const email = 'john doe@example.com';

    const createOrganization = CreateOrganization.create({
        organization: OrganizationStruct.create({
            name: 'My email validation organization',
            uri: 'my-email-validation-organization',
            address: Address.create({
                street: 'My street',
                number: '1',
                postalCode: '9000',
                city: 'Gent',
                country: Country.Belgium,
            }),
        }),
        user: NewUser.create({ email, password: 'My user password' }),
    });

    test.each([
        {
            endpoint: new SignupEndpoint(),
            method: 'POST' as const,
            path: '/sign-up',
            body: NewUser.create({ email, password: 'My user password' }),
            field: 'email',
        },
        {
            endpoint: new CreateAdminEndpoint(),
            method: 'POST' as const,
            path: '/user',
            body: UserStruct.create({ email }),
            field: 'email',
        },
        {
            endpoint: new PatchUserEndpoint(),
            method: 'PATCH' as const,
            path: '/user/some-id',
            body: NewUser.patch({ id: 'some-id', email }),
            field: 'email',
        },
        {
            endpoint: new CreateOrganizationEndpoint(),
            method: 'POST' as const,
            path: '/organizations',
            body: createOrganization,
            field: 'user.email',
        },
    ])(
        '$method $path rejects an invalid email',
        async ({ endpoint, method, path, body, field }) => {
            const request = Request.buildJson(
                method,
                `/v${Version}${path}`,
                'todo-host.be',
                body.encode({ version: Version }),
            );

            await expect(
                testServer.test(endpoint as Endpoint<any, any, any, any>, request),
            ).rejects.toMatchObject({
                code: 'invalid_field',
                message: 'Received an invalid email address',
                field,
            });
        },
    );
});
