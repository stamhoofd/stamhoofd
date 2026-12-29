import type { Organization } from '@stamhoofd/models';
import { BalanceItem, OrganizationFactory, Payment } from '@stamhoofd/models';
import { ApplicationFee } from '@stamhoofd/models/models/ApplicationFee.js';
import type { PaymentProvider } from '@stamhoofd/structures';
import {
    BalanceItemRelation,
    BalanceItemRelationType,
    BalanceItemType,
    PaymentMethod,
    PaymentStatus,
    TranslatedString,
} from '@stamhoofd/structures';
import { ApplicationFeeType } from '@stamhoofd/structures/settlements/ApplicationFeeType.js';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { v4 as uuidv4 } from 'uuid';

import { initAdmin } from './initAdmin.js';

/**
 * An organization that pays service and transaction fees to a selling organization, and what is needed
 * to charge them on 15 January 2026.
 */
export async function initBalanceItemFees() {
    const startOfDay = new Date(Date.UTC(2026, 0, 14, 23, 0, 0));
    const endOfDay = new Date(Date.UTC(2026, 0, 15, 22, 59, 59));
    const noon = new Date(Date.UTC(2026, 0, 15, 11, 0, 0));

    const seller = await new OrganizationFactory({}).create();
    const organization = await new OrganizationFactory({}).create();
    const { adminToken: token } = await initAdmin({
        organization,
        accessRights: [AccessRight.OrganizationFinanceDirector],
    });

    const createItem = async ({
        provider,
        ...data
    }: Partial<BalanceItem> & { provider?: PaymentProvider }) => {
        const item = new BalanceItem();
        item.organizationId = seller.id;
        item.payingOrganizationId = organization.id;
        item.type = BalanceItemType.ServiceFee;
        item.startDate = startOfDay;
        item.endDate = endOfDay;
        item.VATIncluded = false;
        item.VATPercentage = 21;
        if (provider) {
            item.relations.set(
                BalanceItemRelationType.PaymentProvider,
                BalanceItemRelation.create({
                    id: provider,
                    name: TranslatedString.create(provider),
                }),
            );
        }
        Object.assign(item, data);
        await item.save();
        return item;
    };

    const createPayment = async (
        data: Partial<Payment> = {},
        owner: Organization = organization,
    ) => {
        const payment = new Payment();
        payment.organizationId = owner.id;
        payment.method = PaymentMethod.Transfer;
        payment.status = PaymentStatus.Succeeded;
        payment.price = 25_0000;
        payment.createdAt = noon;
        Object.assign(payment, data);
        await payment.save();
        return payment;
    };

    /** A fee that was deducted from a payout. */
    const createApplicationFee = async (
        item: BalanceItem,
        payment: Payment | null,
        amount: number,
        occurredAt = noon,
    ) => {
        const fee = new ApplicationFee();
        fee.externalId = 'fee_' + uuidv4();
        fee.type = ApplicationFeeType.Service;
        fee.amount = amount;
        fee.organizationId = seller.id;
        fee.payingOrganizationId = organization.id;
        fee.payingPaymentId = payment?.id ?? null;
        fee.balanceItemId = item.id;
        fee.occurredAt = occurredAt;
        await fee.save();
        return fee;
    };

    return {
        seller,
        organization,
        token,
        startOfDay,
        endOfDay,
        noon,
        createItem,
        createPayment,
        createApplicationFee,
    };
}
