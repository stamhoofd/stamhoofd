import { Request } from '@stamhoofd/node-endpoints';
import type { Group, Organization } from '@stamhoofd/models';
import {
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    OrganizationRegistrationPeriodFactory,
    RegistrationPeriodFactory,
    UserFactory,
} from '@stamhoofd/models';
import {
    IDRegisterCart,
    IDRegisterCheckout,
    IDRegisterItem,
    PaymentMethod,
    Version,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { v4 as uuidv4 } from 'uuid';
import { pinPlatformData, recordQueries } from '../../../../tests/helpers/QuerySnapshot.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initPayconiq } from '../../../../tests/init/initPayconiq.js';
import { SessionService } from '../../../services/SessionService.js';
import { RegisterMembersEndpoint } from './RegisterMembersEndpoint.js';

/**
 * Query snapshots of a checkout during a registration opening, where many members register for the
 * same activity at once (see tests/helpers/QuerySnapshot.ts)
 */
describe('RegisterMembersEndpoint performance', () => {
    const endpoint = new RegisterMembersEndpoint();
    let organization: Organization;
    let group: Group;
    let restorePlatform: () => Promise<void>;
    // Of the users that check out
    const emails: string[] = [];

    beforeAll(async () => {
        const year = new Date().getFullYear();
        const period = await new RegistrationPeriodFactory({
            startDate: new Date(year - 1, 0, 1),
            endDate: new Date(year + 1, 11, 31),
        }).create();
        organization = await new OrganizationFactory({ period }).create();
        await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
        organization.meta.registrationPaymentConfiguration.paymentMethods.push(
            PaymentMethod.Transfer,
        );
        organization.meta.transferSettings.iban = 'BE68539007547034';
        await initPayconiq({ organization });
        restorePlatform = await pinPlatformData(organization);

        // Limited stock, so the checkouts reserve it in the shared queue of the organization
        group = await new GroupFactory({ organization, price: 15_00, maxMembers: 1000 }).create();
    });

    afterAll(async () => {
        await restorePlatform();
    });

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    /**
     * Creates a member that is ready to check out, and returns the checkout
     */
    async function prepareCheckout(paymentMethod: PaymentMethod) {
        const user = await new UserFactory({ organization }).create();
        emails.push(user.email);
        const member = await new MemberFactory({ organization, user }).create();
        const token = await SessionService.createSession(user);
        const groupPrice = group.settings.prices[0];

        const body = IDRegisterCheckout.create({
            cart: IDRegisterCart.create({
                items: [
                    IDRegisterItem.create({
                        id: uuidv4(),
                        groupPrice,
                        organizationId: organization.id,
                        groupId: group.id,
                        memberId: member.id,
                    }),
                ],
            }),
            paymentMethod,
            redirectUrl: new URL('https://www.example.com'),
            cancelUrl: new URL('https://www.example.com'),
            totalPrice: groupPrice.price.price,
        });
        const request = Request.buildJson(
            'POST',
            `/v${Version}/members/register`,
            organization.getApiHost(),
            body,
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return () => testServer.test(endpoint, request);
    }

    /**
     * The queries of a checkout, after a first checkout filled the caches
     */
    async function recordCheckout(paymentMethod: PaymentMethod) {
        const options = {
            sharedIds: { organization: organization.id, group: group.id },
            values: { email: emails },
        };
        await recordQueries(await prepareCheckout(paymentMethod), options);
        return await recordQueries(await prepareCheckout(paymentMethod), options);
    }

    test('An online payment', async () => {
        const { snapshot, sharedQueries } = await recordCheckout(PaymentMethod.Payconiq);
        expect(snapshot).toMatchSnapshot();
        expect(sharedQueries).toBeLessThanOrEqual(26);
    });

    test('A transfer payment', async () => {
        const { snapshot, sharedQueries } = await recordCheckout(PaymentMethod.Transfer);
        expect(snapshot).toMatchSnapshot();
        expect(sharedQueries).toBeLessThanOrEqual(30);
    });
});
