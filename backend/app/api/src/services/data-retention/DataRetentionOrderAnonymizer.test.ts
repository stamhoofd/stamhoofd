import { AuditLog, OrderFactory, OrganizationFactory, WebshopFactory } from '@stamhoofd/models';
import type { RecordTextAnswer } from '@stamhoofd/structures';
import {
    Customer,
    DataRetentionOrderField,
    RecordAnswer,
    RecordSettings,
    RecordType,
    TranslatedString,
} from '@stamhoofd/structures';

import '../../audit-logs/init.js';
import { AuditLogService } from '../AuditLogService.js';
import { DataRetentionOrderAnonymizer } from './DataRetentionOrderAnonymizer.js';

function textAnswer(id: string, value: string) {
    const answer = RecordAnswer.createDefaultAnswer(
        RecordSettings.create({ id, name: TranslatedString.create(id), type: RecordType.Text }),
    ) as RecordTextAnswer;
    answer.value = value;
    return answer;
}

describe('DataRetentionOrderAnonymizer', () => {
    beforeAll(() => {
        AuditLogService.listen();
    });

    test('Earlier values of an erased field or answer in the audit log are erased too', async () => {
        const organization = await new OrganizationFactory({}).create();
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();
        const order = await AuditLogService.disable(
            async () => await new OrderFactory({ webshop }).create(),
        );

        // Logged with the values: the first change and the change after it
        for (const phone of ['+32 470 11 11 11', '+32 470 22 22 22']) {
            const data = order.data.clone();
            data.customer = Customer.create({
                firstName: 'Jan',
                lastName: 'Peeters',
                email: 'jan@example.com',
                phone,
            });
            data.recordAnswers = new Map([
                ['allergies', textAnswer('allergies', 'Noten ' + phone)],
                ['tshirt', textAnswer('tshirt', 'Maat XL')],
            ]);
            order.data = data;
            await order.save();
        }
        const before = JSON.stringify(await AuditLog.select().where('objectId', order.id).fetch());
        for (const value of ['11 11 11', '22 22 22', 'Noten', 'jan@example.com', 'Maat XL']) {
            expect(before).toContain(value);
        }

        await DataRetentionOrderAnonymizer.eraseData(order.id, {
            orderField: DataRetentionOrderField.Phone,
            recordIds: ['allergies'],
        });

        const logs = await AuditLog.select().where('objectId', order.id).fetch();
        const stored = JSON.stringify(logs);
        for (const erased of ['11 11 11', '22 22 22', 'Noten']) {
            expect(stored).not.toContain(erased);
        }
        for (const kept of ['jan@example.com', 'Maat XL']) {
            expect(stored).toContain(kept);
        }
        // The log still tells that these fields changed
        const keys = logs.flatMap((log) => log.patchList.map((item) => item.key.toKey()));
        expect(keys).toEqual(expect.arrayContaining(['data.customer.phone']));
    });
});
