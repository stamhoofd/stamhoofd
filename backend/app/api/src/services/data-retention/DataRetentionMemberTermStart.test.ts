import {
    DataRetentionMemberField,
    OrganizationRecordsConfiguration,
    PropertyFilter,
    RecordCategory,
    RecordSettings,
} from '@stamhoofd/structures';

import {
    doesRecordsConfigurationAsk,
    getMemberDataTermStart,
} from './DataRetentionMemberTermStart.js';

const createdAt = new Date('2015-01-01T00:00:00.000Z');
const first = new Date('2018-06-30T00:00:00.000Z');
const last = new Date('2020-06-30T00:00:00.000Z');

describe('DataRetentionMemberTermStart', () => {
    describe('getMemberDataTermStart', () => {
        test('Starts at the end of the last registration of a group that asks for it', () => {
            expect(
                getMemberDataTermStart({
                    createdAt,
                    registrations: [
                        { groupId: 'asks', endDate: first },
                        { groupId: 'other', endDate: last },
                    ],
                    isAskedByGroup: (groupId) => groupId === 'asks',
                }),
            ).toEqual(first);
        });

        test('Starts at the end of the last registration when no group asks for it anymore', () => {
            expect(
                getMemberDataTermStart({
                    createdAt,
                    registrations: [
                        { groupId: 'a', endDate: last },
                        { groupId: 'b', endDate: first },
                    ],
                    isAskedByGroup: () => false,
                }),
            ).toEqual(last);
        });

        test('Starts when the member was created without registrations', () => {
            expect(
                getMemberDataTermStart({
                    createdAt,
                    registrations: [],
                    isAskedByGroup: () => true,
                }),
            ).toEqual(createdAt);
        });
    });

    describe('doesRecordsConfigurationAsk', () => {
        test('Built-in fields are asked when they have a filter', () => {
            const config = OrganizationRecordsConfiguration.create({
                phone: PropertyFilter.createDefault(),
            });
            expect(
                doesRecordsConfigurationAsk(config, { field: DataRetentionMemberField.Phone }),
            ).toBe(true);
            expect(
                doesRecordsConfigurationAsk(config, { field: DataRetentionMemberField.Address }),
            ).toBe(false);
        });

        test('The national register number is also asked for tax certificates', () => {
            const config = OrganizationRecordsConfiguration.create({ taxCertificates: true });
            expect(
                doesRecordsConfigurationAsk(config, {
                    field: DataRetentionMemberField.NationalRegisterNumber,
                }),
            ).toBe(true);
        });

        test('Record categories and records are asked when their category is enabled', () => {
            const record = RecordSettings.create({ id: 'record' });
            const child = RecordCategory.create({ id: 'child', records: [record] });
            const config = OrganizationRecordsConfiguration.create({
                recordCategories: [
                    RecordCategory.create({ id: 'enabled', childCategories: [child] }),
                    RecordCategory.create({ id: 'disabled', defaultEnabled: false }),
                ],
            });
            expect(doesRecordsConfigurationAsk(config, { recordCategoryId: 'child' })).toBe(true);
            expect(doesRecordsConfigurationAsk(config, { recordId: 'record' })).toBe(true);
            expect(doesRecordsConfigurationAsk(config, { recordCategoryId: 'disabled' })).toBe(
                false,
            );
        });
    });
});
