import { Language } from '@stamhoofd/types/Language';
import { compileToInMemoryFilter } from './InMemoryFilter.js';
import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilter';
import {
    memberWithRegistrationsBlobInMemoryFilterCompilers,
    privateOrderWithTicketsFilterCompilers,
} from './inMemoryFilterDefinitions.js';
import { MemberDetails } from '../members/MemberDetails.js';

function makeOrder(overrides: Record<string, any> = {}) {
    return {
        id: 'order-1',
        status: 'created',
        number: 1,
        createdAt: new Date('2024-01-01'),
        validAt: null,
        webshopId: 'webshop-1',
        amountToPay: 0,
        payments: [],
        data: {
            customer: { name: 'John Doe', email: 'john@example.com', phone: null },
            cart: { items: [] },
            checkoutMethod: null,
            timeSlot: null,
            discountCodes: [],
            totalPrice: 0,
            amount: 1,
            recordAnswers: {},
            paymentMethod: null,
        },
        ...overrides,
    };
}

function testFilter(filter: StamhoofdFilter, objects: any[], doNotMatch: any[]) {
    const compiled = compileToInMemoryFilter(filter, privateOrderWithTicketsFilterCompilers);
    for (const object of objects) {
        if (compiled(object) !== true) {
            expect.fail(
                `Object ${JSON.stringify(object)} did not match filter ${JSON.stringify(filter)}`,
            );
        }
    }
    for (const object of doNotMatch) {
        if (compiled(object) !== false) {
            expect.fail(
                `Object ${JSON.stringify(object)} matched filter ${JSON.stringify(filter)}, but should not have`,
            );
        }
    }
}

describe('privateOrderWithTicketsFilterCompilers', () => {
    describe('paymentMethod', () => {
        it('supports filtering on the payment method', () => {
            testFilter(
                { paymentMethod: { $eq: 'Transfer' } },
                [makeOrder({ data: { ...makeOrder().data, paymentMethod: 'Transfer' } })],
                [
                    makeOrder({ data: { ...makeOrder().data, paymentMethod: 'Bancontact' } }),
                    makeOrder(),
                ],
            );
        });

        it('supports the pagination filter that is built when sorting on the payment method', () => {
            // Same shape as getSortFilter builds for the next page
            testFilter(
                {
                    $or: [
                        { paymentMethod: { $gt: 'Bancontact' } },
                        { $and: [{ paymentMethod: 'Bancontact' }, { id: { $gt: 'order-1' } }] },
                    ],
                },
                [
                    makeOrder({ data: { ...makeOrder().data, paymentMethod: 'Transfer' } }),
                    makeOrder({
                        id: 'order-2',
                        data: { ...makeOrder().data, paymentMethod: 'Bancontact' },
                    }),
                ],
                [
                    makeOrder({ data: { ...makeOrder().data, paymentMethod: 'Bancontact' } }),
                    makeOrder({
                        id: 'order-0',
                        data: { ...makeOrder().data, paymentMethod: 'Bancontact' },
                    }),
                ],
            );
        });
    });

    describe('recordAnswers', () => {
        it('supports filtering on a checkbox record answer', () => {
            testFilter(
                {
                    recordAnswers: {
                        'record-id-1': {
                            selected: { $eq: true },
                        },
                    },
                },
                [
                    makeOrder({
                        data: {
                            ...makeOrder().data,
                            recordAnswers: { 'record-id-1': { selected: true } },
                        },
                    }),
                ],
                [
                    makeOrder({
                        data: {
                            ...makeOrder().data,
                            recordAnswers: { 'record-id-1': { selected: false } },
                        },
                    }),
                    makeOrder({ data: { ...makeOrder().data, recordAnswers: {} } }),
                ],
            );
        });

        it('supports filtering on a text record answer value', () => {
            testFilter(
                {
                    recordAnswers: {
                        'record-id-1': {
                            value: { $contains: 'hello' },
                        },
                    },
                },
                [
                    makeOrder({
                        data: {
                            ...makeOrder().data,
                            recordAnswers: { 'record-id-1': { value: 'say hello world' } },
                        },
                    }),
                ],
                [
                    makeOrder({
                        data: {
                            ...makeOrder().data,
                            recordAnswers: { 'record-id-1': { value: 'goodbye' } },
                        },
                    }),
                    makeOrder({ data: { ...makeOrder().data, recordAnswers: {} } }),
                ],
            );
        });

        it('supports filtering on a date record answer value', () => {
            testFilter(
                {
                    recordAnswers: {
                        'record-id-1': {
                            // Same filter as the date filter in the UI builds for 'equals'
                            $and: [
                                { dateValue: { $gte: new Date(2023, 5, 10) } },
                                { dateValue: { $lte: new Date(2023, 5, 10, 23, 59, 59, 999) } },
                            ],
                        },
                    },
                },
                [
                    makeOrder({
                        data: {
                            ...makeOrder().data,
                            recordAnswers: {
                                'record-id-1': { dateValue: new Date(2023, 5, 10, 14, 30, 15) },
                            },
                        },
                    }),
                ],
                [
                    makeOrder({
                        data: {
                            ...makeOrder().data,
                            recordAnswers: {
                                'record-id-1': { dateValue: new Date(2023, 5, 11, 14, 30, 15) },
                            },
                        },
                    }),
                    makeOrder({
                        data: {
                            ...makeOrder().data,
                            recordAnswers: { 'record-id-1': { dateValue: null } },
                        },
                    }),
                    makeOrder({ data: { ...makeOrder().data, recordAnswers: {} } }),
                ],
            );
        });

        it('supports filtering on a single-choice record answer', () => {
            testFilter(
                {
                    recordAnswers: {
                        'record-id-1': {
                            selectedChoice: {
                                id: { $eq: 'choice-a' },
                            },
                        },
                    },
                },
                [
                    makeOrder({
                        data: {
                            ...makeOrder().data,
                            recordAnswers: {
                                'record-id-1': { selectedChoice: { id: 'choice-a' } },
                            },
                        },
                    }),
                ],
                [
                    makeOrder({
                        data: {
                            ...makeOrder().data,
                            recordAnswers: {
                                'record-id-1': { selectedChoice: { id: 'choice-b' } },
                            },
                        },
                    }),
                    makeOrder({ data: { ...makeOrder().data, recordAnswers: {} } }),
                ],
            );
        });

        it('supports filtering on a multiple-choice record answer', () => {
            testFilter(
                {
                    recordAnswers: {
                        'record-id-1': {
                            selectedChoices: {
                                id: { $in: ['choice-a'] },
                            },
                        },
                    },
                },
                [
                    makeOrder({
                        data: {
                            ...makeOrder().data,
                            recordAnswers: {
                                'record-id-1': {
                                    selectedChoices: [{ id: 'choice-a' }, { id: 'choice-b' }],
                                },
                            },
                        },
                    }),
                    makeOrder({
                        data: {
                            ...makeOrder().data,
                            recordAnswers: {
                                'record-id-1': { selectedChoices: [{ id: 'choice-a' }] },
                            },
                        },
                    }),
                ],
                [
                    makeOrder({
                        data: {
                            ...makeOrder().data,
                            recordAnswers: {
                                'record-id-1': { selectedChoices: [{ id: 'choice-b' }] },
                            },
                        },
                    }),
                    makeOrder({ data: { ...makeOrder().data, recordAnswers: {} } }),
                ],
            );
        });
    });
});

describe('memberWithRegistrationsBlobInMemoryFilterCompilers', () => {
    function member(birthDay: Date | null, trackingYear: number | null = null) {
        return { details: MemberDetails.create({ firstName: 'Jan', birthDay, trackingYear }) };
    }

    it('filters on the volgjaar instead of the birth year when it is set', () => {
        const trackedIn2014 = member(new Date('2015-06-15T12:00:00.000Z'), 2014);
        const trackedWithoutBirthDay = member(null, 2014);
        const born2014 = member(new Date('2014-06-15T12:00:00.000Z'));

        const equals = compileToInMemoryFilter(
            { birthYear: 2014 },
            memberWithRegistrationsBlobInMemoryFilterCompilers,
        );
        expect([trackedIn2014, trackedWithoutBirthDay, born2014].map(equals)).toEqual([
            true,
            true,
            true,
        ]);

        const born2015 = compileToInMemoryFilter(
            { birthYear: 2015 },
            memberWithRegistrationsBlobInMemoryFilterCompilers,
        );
        expect(born2015(trackedIn2014)).toBe(false);
    });

    it('filters on the birth year in Brussels time', () => {
        // Midnight of 1 January 2016 in Brussels is still 2015 in UTC
        const newYear2016 = member(new Date('2015-12-31T23:00:00.000Z'));
        const born2015 = member(new Date('2015-06-15T12:00:00.000Z'));
        const born2014 = member(new Date('2014-06-15T12:00:00.000Z'));
        const noBirthDay = member(null);

        const equals = compileToInMemoryFilter(
            { birthYear: 2015 },
            memberWithRegistrationsBlobInMemoryFilterCompilers,
        );
        expect([newYear2016, born2015, born2014, noBirthDay].map(equals)).toEqual([
            false,
            true,
            false,
            false,
        ]);

        const atLeast = compileToInMemoryFilter(
            { birthYear: { $gte: 2015 } },
            memberWithRegistrationsBlobInMemoryFilterCompilers,
        );
        expect([newYear2016, born2015, born2014, noBirthDay].map(atLeast)).toEqual([
            true,
            true,
            false,
            false,
        ]);

        // A missing value is smaller than any value, like in the backend
        const before = compileToInMemoryFilter(
            { birthYear: { $lt: 2016 } },
            memberWithRegistrationsBlobInMemoryFilterCompilers,
        );
        expect([newYear2016, born2015, born2014, noBirthDay].map(before)).toEqual([
            false,
            true,
            true,
            true,
        ]);
    });

    it('filters on the name and language', () => {
        const jan = {
            details: MemberDetails.create({
                firstName: 'Jan',
                lastName: 'Peeters',
                language: Language.French,
            }),
        };
        const nameless = { details: MemberDetails.create({}) };
        const filters: StamhoofdFilter[] = [
            { name: { $contains: 'jan peet' } },
            { firstName: { $eq: 'Jan' } },
            { lastName: { $eq: 'Peeters' } },
            { language: { $in: [Language.French] } },
            // The form of “Voornaam is niet leeg”
            { $not: { $or: [{ firstName: { $eq: '' } }, { firstName: { $eq: null } }] } },
        ];

        for (const filter of filters) {
            const matches = compileToInMemoryFilter(
                filter,
                memberWithRegistrationsBlobInMemoryFilterCompilers,
            );
            expect([jan, nameless].map(matches), JSON.stringify(filter)).toEqual([true, false]);
        }

        const withoutFirstName = compileToInMemoryFilter(
            { $or: [{ firstName: { $eq: '' } }, { firstName: { $eq: null } }] },
            memberWithRegistrationsBlobInMemoryFilterCompilers,
        );
        expect([jan, nameless].map(withoutFirstName)).toEqual([false, true]);
    });
});
