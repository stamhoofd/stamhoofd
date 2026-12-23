import {
    BalanceItem,
    BalanceItemRelation,
    BalanceItemRelationType,
    BalanceItemType,
    VATExcemptReason,
} from '../BalanceItem.js';
import { TranslatedString } from '../TranslatedString.js';
import { InvoicedBalanceItem } from './InvoicedBalanceItem.js';

describe('InvoicedBalanceItem', () => {
    describe('createFor', () => {
        function createBalanceItem(
            overrides: Partial<{
                name: string;
                description: string | null;
                type: BalanceItemType;
                relations: Map<BalanceItemRelationType, BalanceItemRelation>;
            }> = {},
        ) {
            return BalanceItem.create({
                unitPrice: 5_00_00,
                amount: 1,
                VATPercentage: 21,
                VATIncluded: true,
                ...overrides,
            });
        }

        test('copies the name and description of an item without relations', () => {
            const invoicedItem = InvoicedBalanceItem.createFor(
                createBalanceItem({ name: 'Kampgeld', description: 'Weekend aan zee' }),
                5_00_00,
            );

            expect(invoicedItem.name).toBe('Kampgeld');
            expect(invoicedItem.description).toBe('Weekend aan zee');
        });

        test('an item without relations and without description is invoiced with an empty description', () => {
            const invoicedItem = InvoicedBalanceItem.createFor(
                createBalanceItem({ name: 'Kampgeld', description: null }),
                5_00_00,
            );

            expect(invoicedItem.name).toBe('Kampgeld');
            expect(invoicedItem.description).toBe('');
        });

        test('an item with relations and without description uses the generated title and description', () => {
            const balanceItem = createBalanceItem({
                type: BalanceItemType.Registration,
                name: 'Jan bij Kapoenen',
                description: null,
                relations: new Map([
                    [
                        BalanceItemRelationType.Group,
                        BalanceItemRelation.create({
                            id: 'group-1',
                            name: new TranslatedString('Kapoenen'),
                        }),
                    ],
                    [
                        BalanceItemRelationType.Member,
                        BalanceItemRelation.create({
                            id: 'member-1',
                            name: new TranslatedString('Jan Janssens'),
                        }),
                    ],
                ]),
            });
            const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 5_00_00);

            expect(invoicedItem.name).toBe(balanceItem.itemTitle);
            expect(invoicedItem.description).toBe(balanceItem.itemDescription);
            expect(invoicedItem.name).not.toBe('Jan bij Kapoenen');
        });

        test('an item with relations and a description uses its own name and description', () => {
            const balanceItem = createBalanceItem({
                type: BalanceItemType.Registration,
                name: 'Jan bij Kapoenen',
                description: 'Inclusief kampvuur',
                relations: new Map([
                    [
                        BalanceItemRelationType.Group,
                        BalanceItemRelation.create({
                            id: 'group-1',
                            name: new TranslatedString('Kapoenen'),
                        }),
                    ],
                ]),
            });
            const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 5_00_00);

            expect(invoicedItem.name).toBe('Jan bij Kapoenen');
            expect(invoicedItem.description).toBe('Inclusief kampvuur');
        });

        test('Create an invoice item for a balance item including VAT with quantity of 1', () => {
            const balanceItem = new BalanceItem();
            balanceItem.name = 'Test Item';
            balanceItem.unitPrice = 5_00_00; // 5 euro, including VAT
            balanceItem.quantity = 1;
            balanceItem.VATPercentage = 21;
            balanceItem.VATIncluded = true;
            balanceItem.VATExcempt = null;

            expect(balanceItem.priceWithVAT).toBe(5_00_00);
            expect(balanceItem.priceWithoutVAT).toBe(4_13_22); // 5 / 1.21 + rounding

            // Create an invoiced balance item for the full quantity
            const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 5_00_00);

            expect(invoicedItem.balanceInvoicedAmount).toBe(5_00_00);
            expect(invoicedItem.quantity).toBe(1_00_00);
            expect(invoicedItem.unitPrice).toBe(4_13_00); // should only be rounded if no difference in output
            expect(invoicedItem.VATPercentage).toBe(21);
            expect(invoicedItem.VATIncluded).toBe(true);
            expect(invoicedItem.VATExcempt).toBeNull();
            expect(invoicedItem.totalWithoutVAT).toBe(4_13_00); // rounded
        });

        test('Create an invoice item for a balance item including VAT with quantity of 3', () => {
            const balanceItem = new BalanceItem();
            balanceItem.name = 'Test Item';
            balanceItem.unitPrice = 5_00_00; // 5 euro, including VAT
            balanceItem.quantity = 3;
            balanceItem.VATPercentage = 21;
            balanceItem.VATIncluded = true;
            balanceItem.VATExcempt = null;

            expect(balanceItem.priceWithVAT).toBe(15_00_00);
            expect(balanceItem.priceWithoutVAT).toBe(12_39_67); // 15 / 1.21 + rounding

            // Create an invoiced balance item for one item
            {
                const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 5_00_00);

                expect(invoicedItem.balanceInvoicedAmount).toBe(5_00_00);
                expect(invoicedItem.quantity).toBe(1_00_00);
                expect(invoicedItem.unitPrice).toBe(4_13_00);
                expect(invoicedItem.VATPercentage).toBe(21);
                expect(invoicedItem.VATIncluded).toBe(true);
                expect(invoicedItem.VATExcempt).toBeNull();
                expect(invoicedItem.totalWithoutVAT).toBe(4_13_00); // rounded
            }

            // Create an invoiced balance item for two items
            {
                const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 10_00_00);

                expect(invoicedItem.balanceInvoicedAmount).toBe(10_00_00);
                expect(invoicedItem.quantity).toBe(2_00_00);
                expect(invoicedItem.unitPrice).toBe(4_13_00);
                expect(invoicedItem.VATPercentage).toBe(21);
                expect(invoicedItem.VATIncluded).toBe(true);
                expect(invoicedItem.VATExcempt).toBeNull();
                expect(invoicedItem.totalWithoutVAT).toBe(8_26_00); // rounded
            }

            // Create an invoiced balance item for three items
            {
                const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 15_00_00);

                expect(invoicedItem.balanceInvoicedAmount).toBe(15_00_00);
                expect(invoicedItem.quantity).toBe(3_00_00);
                expect(invoicedItem.unitPrice).toBe(4_13_22); // not rounded
                expect(invoicedItem.VATPercentage).toBe(21);
                expect(invoicedItem.VATIncluded).toBe(true);
                expect(invoicedItem.VATExcempt).toBeNull();
                expect(invoicedItem.totalWithoutVAT).toBe(12_40_00); // rounded
            }

            // Create an invoiced balance item for half an item
            {
                const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 2_50_00);

                expect(invoicedItem.balanceInvoicedAmount).toBe(2_50_00);
                expect(invoicedItem.quantity).toBe(50_00); // 50% of an item
                expect(invoicedItem.unitPrice).toBe(4_14_00); // changed after reverse rounding
                expect(invoicedItem.VATPercentage).toBe(21);
                expect(invoicedItem.VATIncluded).toBe(true);
                expect(invoicedItem.VATExcempt).toBeNull();
                expect(invoicedItem.totalWithoutVAT).toBe(2_07_00); // rounded
            }

            // Create an invoiced balance item for 1/3 of an item
            {
                const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 1_66_66);

                expect(invoicedItem.balanceInvoicedAmount).toBe(1_66_66);
                expect(invoicedItem.quantity).toBe(33_33); // 33.33% of an item
                expect(invoicedItem.unitPrice).toBe(4_14_00);
                expect(invoicedItem.VATPercentage).toBe(21);
                expect(invoicedItem.VATIncluded).toBe(true);
                expect(invoicedItem.VATExcempt).toBeNull();
                expect(invoicedItem.totalWithoutVAT).toBe(1_38_00); // rounded
            }
        });

        test('Create an invoice item for a balance item excluding VAT with quantity of 1', () => {
            const balanceItem = new BalanceItem();
            balanceItem.name = 'Test Item';
            balanceItem.unitPrice = 20_00; // 0,20 euro, excluding VAT
            balanceItem.quantity = 1;
            balanceItem.VATPercentage = 21;
            balanceItem.VATIncluded = false;
            balanceItem.VATExcempt = null;

            expect(balanceItem.priceWithVAT).toBe(24_20); // 0,242 euro
            expect(balanceItem.priceWithoutVAT).toBe(20_00);

            // Create an invoiced balance item for the full quantity
            const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 24_20);

            expect(invoicedItem.balanceInvoicedAmount).toBe(24_20);
            expect(invoicedItem.quantity).toBe(1_00_00);
            expect(invoicedItem.unitPrice).toBe(20_00);
            expect(invoicedItem.VATPercentage).toBe(21);
            expect(invoicedItem.VATIncluded).toBe(false);
            expect(invoicedItem.VATExcempt).toBeNull();
            expect(invoicedItem.totalWithoutVAT).toBe(20_00);
        });

        test('Create an invoice item for a balance item excluding 0% VAT with quantity of 1', () => {
            const balanceItem = new BalanceItem();
            balanceItem.name = 'Test Item';
            balanceItem.unitPrice = 20_00; // 0,20 euro, excluding VAT
            balanceItem.quantity = 1;
            balanceItem.VATPercentage = 0;
            balanceItem.VATIncluded = false;
            balanceItem.VATExcempt = null;

            expect(balanceItem.priceWithVAT).toBe(20_00);
            expect(balanceItem.priceWithoutVAT).toBe(20_00);

            // Create an invoiced balance item for the full quantity
            const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 20_00);

            expect(invoicedItem.balanceInvoicedAmount).toBe(20_00);
            expect(invoicedItem.quantity).toBe(1_00_00);
            expect(invoicedItem.unitPrice).toBe(20_00);
            expect(invoicedItem.VATPercentage).toBe(0);
            expect(invoicedItem.VATIncluded).toBe(false);
            expect(invoicedItem.VATExcempt).toBeNull();
            expect(invoicedItem.totalWithoutVAT).toBe(20_00);
        });

        test('Create an invoice item for a balance item including 0% VAT with quantity of 1', () => {
            const balanceItem = new BalanceItem();
            balanceItem.name = 'Test Item';
            balanceItem.unitPrice = 20_00; // 0,20 euro, excluding VAT
            balanceItem.quantity = 1;
            balanceItem.VATPercentage = 0;
            balanceItem.VATIncluded = true;
            balanceItem.VATExcempt = null;

            expect(balanceItem.priceWithVAT).toBe(20_00);
            expect(balanceItem.priceWithoutVAT).toBe(20_00);

            // Create an invoiced balance item for the full quantity
            const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 20_00);

            expect(invoicedItem.balanceInvoicedAmount).toBe(20_00);
            expect(invoicedItem.quantity).toBe(1_00_00);
            expect(invoicedItem.unitPrice).toBe(20_00);
            expect(invoicedItem.VATPercentage).toBe(0);
            expect(invoicedItem.VATIncluded).toBe(true);
            expect(invoicedItem.VATExcempt).toBeNull();
            expect(invoicedItem.totalWithoutVAT).toBe(20_00);
        });

        test('Create an invoice item for a balance item excluding VAT with quantity of 1 that is excempt VAT', () => {
            const balanceItem = new BalanceItem();
            balanceItem.name = 'Test Item';
            balanceItem.unitPrice = 20_00; // 0,20 euro, excluding VAT
            balanceItem.quantity = 1;
            balanceItem.VATPercentage = 21;
            balanceItem.VATIncluded = false;
            balanceItem.VATExcempt = VATExcemptReason.IntraCommunityServices;

            expect(balanceItem.priceWithVAT).toBe(20_00);
            expect(balanceItem.priceWithoutVAT).toBe(20_00);

            // Create an invoiced balance item for the full quantity
            const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 20_00);

            expect(invoicedItem.balanceInvoicedAmount).toBe(20_00);
            expect(invoicedItem.quantity).toBe(1_00_00);
            expect(invoicedItem.unitPrice).toBe(20_00);
            expect(invoicedItem.VATPercentage).toBe(21);
            expect(invoicedItem.VATIncluded).toBe(false);
            expect(invoicedItem.VATExcempt).toBe(VATExcemptReason.IntraCommunityServices);
            expect(invoicedItem.totalWithoutVAT).toBe(20_00);
        });

        test('Create an invoice item for a balance item including VAT with quantity of 1 that is excempt VAT', () => {
            const balanceItem = new BalanceItem();
            balanceItem.name = 'Test Item';
            balanceItem.unitPrice = 24_20; // 0,242 euro, including VAT
            balanceItem.quantity = 1;
            balanceItem.VATPercentage = 21;
            balanceItem.VATIncluded = true;
            balanceItem.VATExcempt = VATExcemptReason.IntraCommunityServices;

            expect(balanceItem.priceWithVAT).toBe(20_00);
            expect(balanceItem.priceWithoutVAT).toBe(20_00);

            // Create an invoiced balance item for the full quantity (0,20 is payable or invoiceable, the system should treat that as one item)
            const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 20_00);

            expect(invoicedItem.balanceInvoicedAmount).toBe(20_00);
            expect(invoicedItem.quantity).toBe(1_00_00);
            expect(invoicedItem.unitPrice).toBe(20_00);
            expect(invoicedItem.VATPercentage).toBe(21);
            expect(invoicedItem.VATIncluded).toBe(true);
            expect(invoicedItem.VATExcempt).toBe(VATExcemptReason.IntraCommunityServices);
            expect(invoicedItem.totalWithoutVAT).toBe(20_00);
        });

        test('Paying 1/3 of a balance item causes 33.33% quantity', () => {
            const balanceItem = new BalanceItem();
            balanceItem.name = 'Test Item';
            balanceItem.unitPrice = 30_00; // = 0,30 euro
            balanceItem.quantity = 1;
            balanceItem.VATPercentage = 21;
            balanceItem.VATIncluded = false;
            balanceItem.VATExcempt = VATExcemptReason.IntraCommunityServices;

            expect(balanceItem.priceWithVAT).toBe(30_00);
            expect(balanceItem.priceWithoutVAT).toBe(30_00);

            const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 10_00);

            expect(invoicedItem.balanceInvoicedAmount).toBe(10_00);
            expect(invoicedItem.quantity).toBe(33_33);
            expect(invoicedItem.unitPrice).toBe(30_00); // = 0,30 euro
            expect(invoicedItem.VATPercentage).toBe(21);
            expect(invoicedItem.VATIncluded).toBe(false);
            expect(invoicedItem.VATExcempt).toBe(VATExcemptReason.IntraCommunityServices);
            expect(invoicedItem.totalWithoutVAT).toBe(10_00); // rounded
        });
    });

    describe('createFor details', () => {
        test('copies relations, startDate and endDate from the balance item', () => {
            const relations = new Map([
                [
                    BalanceItemRelationType.Group,
                    BalanceItemRelation.create({
                        id: 'group-1',
                        name: new TranslatedString('Kapoenen'),
                    }),
                ],
            ]);
            const balanceItem = BalanceItem.create({
                unitPrice: 5_00_00,
                amount: 1,
                VATPercentage: 21,
                VATIncluded: true,
                relations,
                startDate: new Date('2025-09-01T00:00:00.000Z'),
                endDate: new Date('2026-08-31T00:00:00.000Z'),
            });

            const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 5_00_00);

            expect(invoicedItem.relations.get(BalanceItemRelationType.Group)?.id).toBe('group-1');
            expect(invoicedItem.relations).not.toBe(relations);
            expect(invoicedItem.startDate).toEqual(new Date('2025-09-01T00:00:00.000Z'));
            expect(invoicedItem.endDate).toEqual(new Date('2026-08-31T00:00:00.000Z'));
        });

        test('falls back to the creation date without a start date', () => {
            const createdAt = new Date('2026-11-05T10:00:00.000Z');
            const balanceItem = BalanceItem.create({
                name: 'Manual item',
                unitPrice: 5_00_00,
                amount: 1,
                VATPercentage: 21,
                createdAt,
            });

            const invoicedItem = InvoicedBalanceItem.createFor(balanceItem, 5_00_00);

            expect(invoicedItem.startDate).toEqual(createdAt);
        });
    });

    describe('sort', () => {
        function item(name: string, totalWithoutVAT: number, startDate: Date | null) {
            return InvoicedBalanceItem.create({
                name,
                unitPrice: totalWithoutVAT * 100,
                quantity: 1_00_00,
                startDate,
            });
        }

        test('dated items come first from old to new, then undated items, both from high to low price', () => {
            const items = [
                item('undated cheap', 5_00, null),
                item('new cheap', 1_00, new Date('2026-01-01')),
                item('undated expensive', 50_00, null),
                item('old', 10_00, new Date('2025-01-01')),
                item('new expensive', 20_00, new Date('2026-01-01')),
            ];

            expect(InvoicedBalanceItem.sort(items).map((i) => i.name)).toEqual([
                'old',
                'new expensive',
                'new cheap',
                'undated expensive',
                'undated cheap',
            ]);
        });

        test('items of the same day are ordered by type before price', () => {
            const fee = (name: string, type: BalanceItemType, price: number, startDate: string) => {
                const fee = item(name, price, new Date(startDate));
                fee.type = type;
                return fee;
            };
            const { ServiceFee, TransferFee } = BalanceItemType;

            // Stripe fees start at midnight UTC, other fees at midnight in Brussels
            const items = [
                fee('transfer 2', TransferFee, 9_00, '2026-12-02T00:00:00Z'),
                fee('service 2', ServiceFee, 1_00, '2026-12-02T00:00:00Z'),
                fee('manual service 2', ServiceFee, 5_00, '2026-12-01T23:00:00Z'),
                fee('manual transfer 1', TransferFee, 3_00, '2026-11-30T23:00:00Z'),
                fee('service 1', ServiceFee, 8_00, '2026-12-01T00:00:00Z'),
                fee('transfer 1', TransferFee, 2_00, '2026-12-01T00:00:00Z'),
            ];

            expect(InvoicedBalanceItem.sort(items).map((i) => i.name)).toEqual([
                'service 1',
                'manual transfer 1',
                'transfer 1',
                'manual service 2',
                'service 2',
                'transfer 2',
            ]);
        });

        test('same date and price falls back to the name', () => {
            const date = new Date('2025-01-01');
            const items = [item('B', 10_00, date), item('A', 10_00, date)];

            expect(InvoicedBalanceItem.sort(items).map((i) => i.name)).toEqual(['A', 'B']);
        });
    });
});
