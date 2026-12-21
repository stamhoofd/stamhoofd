import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import { OrganizationFactory, Payment, UserFactory } from '@stamhoofd/models';
import { PaymentMethod, PaymentStatus, Permissions } from '@stamhoofd/structures';
import { BreakdownRequest } from '@stamhoofd/structures/breakdown/BreakdownRequest.js';
import type { PaymentBreakdown } from '@stamhoofd/structures/PaymentBreakdown.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { PostPaymentBreakdownEndpoint } from './PostPaymentBreakdownEndpoint.js';

describe('Endpoint.PostPaymentBreakdownEndpoint', () => {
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

    async function breakdown(
        organization: Organization,
        ids: string[],
        level = PermissionLevel.Full,
    ) {
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level }),
        }).create();
        const token = await SessionService.createSession(user);
        const request = Request.post({
            path: '/payments/breakdown',
            host: organization.getApiHost(),
            headers: { authorization: 'Bearer ' + token.accessToken },
            body: new BreakdownRequest({
                filter:
                    ids.length <= 1000
                        ? { id: { $in: ids } }
                        : {
                              $or: [
                                  { id: { $in: ids.slice(0, 1000) } },
                                  { id: { $in: ids.slice(1000) } },
                              ],
                          },
                search: null,
                path: [],
                narrowFilter: null,
            }),
        });
        return testServer.test<PaymentBreakdown>(new PostPaymentBreakdownEndpoint(), request);
    }

    test('only includes selected payments from this organization among 1001 IDs', async () => {
        const organization = await new OrganizationFactory({}).create();
        const other = await new OrganizationFactory({}).create();
        const foreign = await createPayment(other, 25_0000);
        const selected = await createPayment(organization, 40_0000);
        await createPayment(organization, 10_0000);
        const ids = [foreign, ...Array.from({ length: 999 }, () => crypto.randomUUID()), selected];
        const response = await breakdown(organization, ids);
        expect(response.status).toBe(200);
        expect(response.body.paymentCount).toBe(1);
        expect(response.body.price).toBe(40_0000);
    });

    test('requires financial permissions even with an explicit payment ID', async () => {
        const organization = await new OrganizationFactory({}).create();
        const id = await createPayment(organization, 40_0000);
        await expect(breakdown(organization, [id], PermissionLevel.Read)).rejects.toMatchObject({
            code: 'permission_denied',
            statusCode: 403,
        });
    });
});
