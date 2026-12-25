import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import type { Organization, User as UserModel } from '@stamhoofd/models';
import { Image, RateLimiter, User } from '@stamhoofd/models';
import { UploadedFile } from '@stamhoofd/models/models/UploadedFile.js';
import { File } from '@stamhoofd/structures';

import { Context } from '../../../helpers/Context.js';

type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = File;

export const limiter = new RateLimiter({
    limits: [
        {
            // Max 100 per hour
            limit: 100,
            duration: 60 * 1000 * 60,
        },
    ],
});

/**
 * Returns the original of an uploaded image with a signed url, to crop it again without losing quality.
 *
 * The original can show more than the image everyone sees, such as the part that was cropped away. So seeing the image is
 * not enough: only the uploader and the administrators who manage the uploader or the public images of the organization
 * get it.
 */
export class GetImageSourceEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/images/@id/source', { id: String });

        if (params) {
            return [true, params as Params];
        }

        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        // The organization is optional: the admin app is not scoped to one
        const organization = await Context.setOptionalOrganizationScope();
        const { user } = await Context.authenticate();

        limiter.track(user.id, 1);

        const image = await Image.getByID(request.params.id);
        const upload = image ? await UploadedFile.getByID(image.source.id) : undefined;

        // The same error for an unknown image, so nobody can find out which images exist
        if (!image || !upload || !(await this.canAccess(upload, organization, user))) {
            throw Context.auth.error();
        }

        // The original is always stored privately, also for a public image
        const file = new File({ ...image.source, isPrivate: true });
        if (!(await file.sign())) {
            throw new SimpleError({
                code: 'not_available',
                message: 'File signing is not available',
                statusCode: 503,
            });
        }

        // The signed url itself is added by FileSignService when the response is sent
        return new Response(file);
    }

    private async canAccess(
        upload: UploadedFile,
        organization: Organization | null,
        user: UserModel,
    ): Promise<boolean> {
        if (upload.userId === user.id) {
            return true;
        }

        if (
            !upload.isPrivate &&
            organization &&
            upload.organizationId === organization.id &&
            (await Context.auth.hasFullAccess(organization.id))
        ) {
            return true;
        }

        const uploader = upload.userId ? await User.getByID(upload.userId) : undefined;
        return !!uploader && (await Context.auth.canDownloadFileOfUser(uploader));
    }
}
