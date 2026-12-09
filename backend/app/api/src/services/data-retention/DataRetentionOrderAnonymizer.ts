import { EmailRecipient, Order } from '@stamhoofd/models';
import type { Customer, OrderData } from '@stamhoofd/structures';
import { DataRetentionOrderField, Gender } from '@stamhoofd/structures';

import { AuditLogService } from '../AuditLogService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { DataRetentionMemberAnonymizer } from './DataRetentionMemberAnonymizer.js';

/**
 * Removes the personal data of an order: the customer, the answers, the delivery address and the comments.
 * Products, amounts and the status stay. The payer stays on the payment, because accounting needs it.
 */
export function anonymizeOrderData(data: OrderData) {
    data.removePersonalData();
    data.address = null;
    data.comments = '';
    for (const item of data.cart.items) {
        item.uitpasNumbers = [];
    }
}

function getCustomers(data: OrderData): Customer[] {
    return [data.customer, ...data.cart.items.flatMap((item) => (item.customer ? [item.customer] : []))];
}

export function hasOrderFieldData(data: OrderData, orderField: DataRetentionOrderField): boolean {
    switch (orderField) {
        case DataRetentionOrderField.EmailAddress:
            return getCustomers(data).some((customer) => !!customer.email);
        case DataRetentionOrderField.Phone:
            return getCustomers(data).some((customer) => !!customer.phone);
        case DataRetentionOrderField.Address:
            return !!data.address || getCustomers(data).some((customer) => !!customer.address);
        case DataRetentionOrderField.BirthDay:
            return getCustomers(data).some((customer) => !!customer.birthDay);
        case DataRetentionOrderField.Gender:
            return getCustomers(data).some((customer) => customer.gender !== Gender.Other);
    }
}

/**
 * Ids of the questions that have an answer on the order: on the checkout and on the cart items.
 */
export function getOrderAnswerIds(data: OrderData): Set<string> {
    return new Set([
        ...data.recordAnswers.keys(),
        ...data.cart.items.flatMap((item) => [...item.recordAnswers.keys()]),
    ]);
}

/**
 * Erases one customer field and the answers to these questions, on the checkout and on every cart item.
 */
export function eraseOrderData(
    data: OrderData,
    { orderField, recordIds }: { orderField: DataRetentionOrderField | null; recordIds: string[] },
) {
    for (const customer of getCustomers(data)) {
        switch (orderField) {
            case DataRetentionOrderField.EmailAddress:
                customer.email = '';
                break;
            case DataRetentionOrderField.Phone:
                customer.phone = '';
                break;
            case DataRetentionOrderField.Address:
                customer.address = null;
                break;
            case DataRetentionOrderField.BirthDay:
                customer.birthDay = null;
                break;
            case DataRetentionOrderField.Gender:
                customer.gender = Gender.Other;
                break;
        }
    }
    if (orderField === DataRetentionOrderField.Address) {
        data.address = null;
    }

    if (recordIds.length > 0) {
        const remove = (answers: Map<string, unknown>) => {
            for (const id of recordIds) {
                answers.delete(id);
            }
        };
        remove(data.recordAnswers);
        for (const item of data.cart.items) {
            remove(item.recordAnswers);
        }
    }
}

export class DataRetentionOrderAnonymizer {
    static async anonymize(orderId: string): Promise<void> {
        const order = await Order.getByID(orderId);
        if (!order || order.anonymizedAt) {
            return;
        }

        // Logged first: a restored backup, or a failure halfway, anonymizes the order again the next night
        await DeletionLogService.add('anonymized-order', order.id);

        await AuditLogService.disable(async () => {
            const data = order.data.clone();
            anonymizeOrderData(data);
            order.data = data;
            order.userId = null;
            order.anonymizedAt = new Date();
            await order.save();

            const recipients = await EmailRecipient.select().where('objectId', order.id).fetch();
            for (const recipient of recipients) {
                recipient.firstName = null;
                recipient.lastName = null;
                recipient.email = null;
                recipient.replacements = [];
                await recipient.save();
            }
        });

        await DataRetentionMemberAnonymizer.anonymizeAuditLogsOf([order.id]);
    }

    /**
     * Never writes the erased values to the audit log.
     */
    static async eraseData(
        orderId: string,
        fields: { orderField: DataRetentionOrderField | null; recordIds: string[] },
    ): Promise<void> {
        const order = await Order.getByID(orderId);
        if (!order || order.anonymizedAt) {
            return;
        }
        await AuditLogService.disable(async () => {
            const data = order.data.clone();
            eraseOrderData(data, fields);
            order.data = data;
            await order.save();
        });
    }
}
