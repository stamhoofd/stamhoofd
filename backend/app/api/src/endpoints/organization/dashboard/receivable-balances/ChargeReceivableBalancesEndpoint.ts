import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    CountFilteredRequest,
    CountResponse,
    PaymentCustomer,
    PaymentMethod,
    ReceivableBalanceType,
} from '@stamhoofd/structures';

import { Context } from '../../../../helpers/Context.js';
import { GetReceivableBalancesEndpoint } from './GetReceivableBalancesEndpoint.js';
import type { BalanceItem } from '@stamhoofd/models';
import { Organization, Platform, User } from '@stamhoofd/models';
import { CachedBalance } from '@stamhoofd/models';
import { PaymentService } from '../../../../services/PaymentService.js';
import { SimpleError } from '@stamhoofd/common-errors';
import { PaymentMandateService } from '../../../../services/PaymentMandateService.js';
import { BalanceItemService } from '../../../../services/BalanceItemService.js';
import { CreditPaymentService } from '../../../../services/CreditPaymentService.js';
import { QueueHandler } from '@stamhoofd/queues';
import { OrganizationAdminService } from '../../../../services/OrganizationAdminService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type Body = CountFilteredRequest;
type ResponseBody = undefined;

export class ChargeReceivableBalancesEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = CountFilteredRequest as Decoder<CountFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/receivable-balances/charge', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const sellingOrganization = await Context.setOrganizationScope();
        const { user } = await Context.authenticate();
        const platform = await Platform.getShared();

        if (!(await Context.auth.canManageFinances(sellingOrganization.id))) {
            throw Context.auth.error();
        }
        const queue = {
            queue: 'charge-receivable-balances',
            id: sellingOrganization.id,
        } as const;

        if (QueueHandler.isRunning(queue)) {
            throw new SimpleError({
                code: 'charge_pending',
                message: 'Already pending charge',
                human: $t('%Zbh'),
            });
        }

        const chargeBalances = async () => {
            const query = await GetReceivableBalancesEndpoint.buildQuery(request.body);

            for await (const cachedBalance of query.all()) {
                if (cachedBalance.organizationId !== sellingOrganization.id) {
                    throw new SimpleError({
                        code: 'wrong_organization',
                        message: 'Cannot charge a cached balance from a different organization',
                    });
                }
                let payingOrganization: Organization | null = null;
                if (cachedBalance.objectType === ReceivableBalanceType.organization) {
                    const p = await Organization.getByID(cachedBalance.objectId);
                    if (!p || !(await Context.auth.hasFullAccess(p))) {
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Unexpected missing paying organization id',
                        });
                        continue;
                    }
                    payingOrganization = p;
                }

                // Locked until the payment exists: new credits can't pay the same amounts in the meantime
                const charge = async () => {
                    if (payingOrganization) {
                        // Credits first, the remaining amount is charged below
                        await CreditPaymentService.payOutstanding({
                            sellingOrganization,
                            payingOrganization,
                            adminUserId: user.id,
                            includeNotDue: true,
                        });
                    }

                    // todo
                    const items = await CachedBalance.balanceForObjects(
                        cachedBalance.organizationId,
                        [cachedBalance.objectId],
                        cachedBalance.objectType,
                    );

                    if (items.length === 0) {
                        logger.emit({
                            severityNumber: SeverityNumber.INFO,
                            body: 'No outstanding balance to charge',
                        });
                        return;
                    }

                    const map: Map<BalanceItem, number> = new Map();
                    let total = 0;
                    for (const i of items) {
                        map.set(i, i.priceOpen);
                        total += i.priceOpen;
                    }
                    if (total <= 0) {
                        return;
                    }

                    if (
                        total <= 4_00_00 &&
                        sellingOrganization.id === platform.membershipOrganizationId &&
                        STAMHOOFD.userMode === 'organization'
                    ) {
                        // Skip too small payments for Stamhoofd
                        logger.emit({
                            severityNumber: SeverityNumber.INFO,
                            body: 'Skipped charging balance below the minimum payment amount',
                        });
                        return;
                    }

                    let customerUser: User | null = null;
                    if (
                        cachedBalance.objectType === ReceivableBalanceType.user ||
                        cachedBalance.objectType === ReceivableBalanceType.userWithoutMembers
                    ) {
                        const p = await User.getByID(cachedBalance.objectId);
                        if (!p || !Context.auth.checkScope(p.organizationId)) {
                            logger.emit({
                                severityNumber: SeverityNumber.WARN,
                                body: 'Unexpected missing customer user id',
                            });
                            return;
                        }
                        customerUser = p;
                    }

                    const mandates = await PaymentMandateService.getMandates({
                        sellingOrganization,
                        user: customerUser,
                        payingOrganization,
                    });

                    if (!mandates.find((m) => m.isDefault)) {
                        // Not possible
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'No payment mandates found',
                        });
                        return;
                    }

                    // The default if usable, otherwise the most recent usable one
                    const mandate = PaymentMandateService.groupByMandate(mandates).mandates.find(
                        (m) => !m.isBlocked,
                    );

                    if (!mandate) {
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'No usable payment mandate found',
                        });
                        return;
                    }

                    if (payingOrganization) {
                        const admins =
                            await OrganizationAdminService.getFullAdmins(payingOrganization);
                        customerUser = admins.length > 0 ? admins[0] : null;
                    }
                    const customer = payingOrganization
                        ? await CreditPaymentService.getDefaultCustomer(payingOrganization)
                        : PaymentCustomer.create({
                              firstName: customerUser?.firstName,
                              lastName: customerUser?.lastName,
                              email: customerUser?.email ?? null,
                          });

                    await PaymentService.createPayment({
                        balanceItems: map,
                        checkout: {
                            paymentMethod: PaymentMethod.Unknown,
                            totalPrice: null,
                            customer,
                            cancelUrl: null,
                            redirectUrl: null,
                        },
                        user: customerUser,
                        adminUserId: user.id,
                        organization: sellingOrganization,
                        payingOrganization,
                        serviceFeeType: 'system',
                        createMandate: null,
                        useMandate: mandate,
                        paymentConfiguration:
                            sellingOrganization.meta.registrationPaymentConfiguration,
                        privatePaymentConfiguration:
                            sellingOrganization.privateMeta.registrationPaymentConfiguration,
                    });

                    // Clear cache while looping, to update the table while we are charging
                    // Make sure the user can refresh data and see the updated cached amounts
                    await BalanceItemService.flushCaches(sellingOrganization.id);
                };
                await (payingOrganization
                    ? CreditPaymentService.runLocked(
                          sellingOrganization,
                          payingOrganization,
                          charge,
                      )
                    : charge());
            }
        };
        await QueueHandler.schedule({ ...queue, handler: chargeBalances });

        return new Response(undefined, 201);
    }
}
