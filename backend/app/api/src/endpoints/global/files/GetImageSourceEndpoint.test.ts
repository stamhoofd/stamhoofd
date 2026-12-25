import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, User } from '@stamhoofd/models';
import {
    Image,
    MemberFactory,
    OrganizationFactory,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { Permissions, ResolutionRequest } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { FileStorageMocker } from '../../../../tests/helpers/FileStorageMocker.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { UploadedFileService } from '../../../services/UploadedFileService.js';
import { GetImageSourceEndpoint } from './GetImageSourceEndpoint.js';

const photo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"/>');

describe('Endpoint.GetImageSource', () => {
    const endpoint = new GetImageSourceEndpoint();
    const storage = new FileStorageMocker();

    beforeEach(() => storage.start());
    afterEach(() => storage.stop());

    async function upload(user: User, organization: Organization, isPrivate: boolean) {
        const image = await Image.create(
            photo,
            'image/svg+xml',
            [ResolutionRequest.create({ height: 100 })],
            isPrivate,
            user,
            organization,
        );
        await UploadedFileService.register(image.source, {
            organizationId: organization.id,
            userId: user.id,
            isPrivate,
        });
        return image;
    }

    async function getSource(id: string, organization: Organization, user: User) {
        const session = await SessionService.createSession(user);
        const request = Request.buildJson(
            'GET',
            '/v1/images/' + id + '/source',
            organization.getApiHost(),
        );
        request.headers.authorization = 'Bearer ' + session.accessToken;
        return await testServer.test(endpoint, request);
    }

    async function setup() {
        const organization = await new OrganizationFactory({}).create();
        const create = (level: PermissionLevel) =>
            new UserFactory({ organization, permissions: Permissions.create({ level }) }).create();
        return {
            organization,
            uploader: await create(PermissionLevel.Write),
            admin: await create(PermissionLevel.Full),
            colleague: await create(PermissionLevel.Write),
            visitor: await new UserFactory({ organization }).create(),
        };
    }

    test('the uploader gets the original with a signed url', async () => {
        const { organization, visitor } = await setup();
        const image = await upload(visitor, organization, true);

        const { body } = await getSource(image.id, organization, visitor);

        expect(body.id).toBe(image.source.id);
        expect(body.isPrivate).toBe(true);
        expect(new URL(body.signedUrl!).searchParams.has('X-Amz-Signature')).toBe(true);
    });

    test('a full administrator gets the original of a public image of the organization', async () => {
        const { organization, uploader, admin } = await setup();
        const image = await upload(uploader, organization, false);

        expect((await getSource(image.id, organization, admin)).body.id).toBe(image.source.id);
    });

    test('nobody else learns that an image exists', async () => {
        const { organization, uploader, colleague, visitor } = await setup();
        const other = await setup();
        const image = await upload(uploader, organization, false);

        for (const [id, scope, user] of [
            [image.id, organization, colleague],
            [image.id, organization, visitor],
            [image.id, other.organization, other.admin],
            ['00000000-0000-4000-8000-000000000000', organization, uploader],
        ] as const) {
            await expect(getSource(id, scope, user)).rejects.toMatchObject({
                code: 'permission_denied',
            });
        }
    });

    test('a full administrator gets the original of a private image of someone they manage', async () => {
        const { organization, admin, colleague, visitor } = await setup();
        const member = await new MemberFactory({ organization, user: visitor }).create();
        await new RegistrationFactory({ member, organization }).create();
        const image = await upload(visitor, organization, true);

        expect((await getSource(image.id, organization, admin)).body.id).toBe(image.source.id);
        await expect(getSource(image.id, organization, colleague)).rejects.toMatchObject({
            code: 'permission_denied',
        });
    });

    test('a full administrator does not get the original of a private image of someone they do not manage', async () => {
        const { organization, admin } = await setup();
        const other = await setup();
        const image = await upload(other.visitor, organization, true);

        await expect(getSource(image.id, organization, admin)).rejects.toMatchObject({
            code: 'permission_denied',
        });
    });
});
