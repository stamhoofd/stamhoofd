import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import { OrganizationFactory, Payment, UserFactory } from '@stamhoofd/models';
import type { PaginatedResponse, PaymentGeneral } from '@stamhoofd/structures';
import {
    CountFilteredRequest,
    CountResponse,
    LimitedFilteredRequest,
    PaymentMethod,
    PaymentStatus,
    Permissions,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { PostPaymentsEndpoint } from './PostPaymentsEndpoint.js';
import { PostPaymentsCountEndpoint } from './PostPaymentsCountEndpoint.js';

describe('Payment list and count by POST', () => {
    async function createPayment(organization: Organization, price: number) {
        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.method = PaymentMethod.PointOfSale;
        payment.status = PaymentStatus.Succeeded;
        payment.price = price;
        payment.paidAt = new Date();
        await payment.save();
        return payment.id;
    }

    async function payments(
        organization: Organization,
        ids: string[],
        level: PermissionLevel,
        count: boolean,
    ) {
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level }),
        }).create();
        const token = await SessionService.createSession(user);
        const headers = { authorization: 'Bearer ' + token.accessToken };
        const host = organization.getApiHost();
        const filter = { id: { $in: ids } };
        if (count) {
            const response = await testServer.test<CountResponse>(
                new PostPaymentsCountEndpoint(),
                Request.post({
                    path: '/payments/count',
                    host,
                    headers,
                    body: new CountFilteredRequest({ filter }),
                }),
            );
            return response.body.count;
        }
        const response = await testServer.test<
            PaginatedResponse<PaymentGeneral[], LimitedFilteredRequest>
        >(
            new PostPaymentsEndpoint(),
            Request.post({
                path: '/payments',
                host,
                headers,
                body: new LimitedFilteredRequest({ filter, limit: 100 }),
            }),
        );
        return response.body.results.map((payment) => payment.id);
    }

    test.each([true, false])(
        'only includes selected payments from the current organization (count: %s)',
        async (count) => {
            const organization = await new OrganizationFactory({}).create();
            const other = await new OrganizationFactory({}).create();
            const foreign = await createPayment(other, 25_0000);
            const selected = await createPayment(organization, 40_0000);
            await createPayment(organization, 10_0000);
            const result = await payments(
                organization,
                [foreign, selected],
                PermissionLevel.Full,
                count,
            );
            expect(result).toEqual(count ? 1 : [selected]);
        },
    );

    test.each([true, false])(
        'requires financial permissions even with an explicit payment ID (count: %s)',
        async (count) => {
            const organization = await new OrganizationFactory({}).create();
            const id = await createPayment(organization, 40_0000);
            await expect(
                payments(organization, [id], PermissionLevel.Read, count),
            ).rejects.toMatchObject({
                code: 'permission_denied',
                statusCode: 403,
            });
        },
    );
});
