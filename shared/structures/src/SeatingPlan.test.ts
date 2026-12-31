import { ObjectData } from '@stamhoofd/common-encoding';

import {
    ReservedSeat,
    SeatingMasterplan,
    SeatingMasterplanElement,
    SeatingMasterplanElementType,
    SeatingMasterplanZone,
    SeatingPlan,
    SeatingPlanCategory,
    SeatingPlanRow,
    SeatingPlanSeat,
    SeatingPlanSection,
    SeatMarkings,
    SeatType,
} from './SeatingPlan.js';
import { Version } from './Version.js';
import { Product } from './webshops/Product.js';
import { Webshop } from './webshops/Webshop.js';
import { WebshopMetaData } from './webshops/WebshopMetaData.js';

describe('SeatingPlan', () => {
    describe('getCategoryColor', () => {
        function getColors(prices: number[]) {
            const plan = SeatingPlan.create({
                categories: prices.map((price, i) =>
                    SeatingPlanCategory.create({ id: i.toString(), price }),
                ),
            });
            return plan.categories.map((c) => plan.getCategoryColor(c.id));
        }

        test('Eight categories all look different', () => {
            const colors = getColors([0, 1, 2, 3, 4, 5, 6, 7]);
            expect(colors[0]).toBe('');
            expect(new Set(colors).size).toBe(8);
            expect(new Set(getColors([1, 1, 2, 3, 4, 5, 6, 7])).size).toBe(8);
        });

        test('Every category after the first one has a color', () => {
            expect(getColors(new Array(20).fill(0)).slice(1)).not.toContain('');
        });

        test('A chosen color replaces the automatic one, without changing the other categories', () => {
            const plan = SeatingPlan.create({
                categories: [0, 1, 2].map((i) =>
                    SeatingPlanCategory.create({
                        id: i.toString(),
                        color: i === 2 ? null : '#123456',
                    }),
                ),
            });
            expect(plan.categories.map((c) => plan.getCategoryColor(c.id))).toEqual([
                '#123456',
                '#123456',
                getColors([0, 0, 0])[2],
            ]);
        });

        test('Seats of a deleted category look different from a first category with an extra price', () => {
            const plan = SeatingPlan.create({
                categories: [SeatingPlanCategory.create({ id: 'vip', price: 5_0000 })],
            });
            expect(plan.getCategoryColor('deleted')).toBe('');
            expect(plan.getCategoryColor('vip')).not.toBe('');
        });
    });

    describe('adjustSeatsForBetterFit', () => {
        function expectAdjustedSeats(input: string, output: string) {
            const reserved: ReservedSeat[] = [];
            const selected: ReservedSeat[] = [];
            const seats: SeatingPlanSeat[] = [];
            const expectedResponse: ReservedSeat[] = [];

            // - = available seat
            // R = reserved seat
            // X = selected seat
            //   = hallway

            for (const [i, char] of input.split('').entries()) {
                if (char == 'R') {
                    seats.push(
                        SeatingPlanSeat.create({
                            label: (i + 1).toString(),
                        }),
                    );
                    reserved.push(
                        ReservedSeat.create({
                            section: 'm',
                            row: 'A',
                            seat: (i + 1).toString(),
                        }),
                    );
                } else if (char == 'X') {
                    seats.push(
                        SeatingPlanSeat.create({
                            label: (i + 1).toString(),
                        }),
                    );
                    selected.push(
                        ReservedSeat.create({
                            section: 'm',
                            row: 'A',
                            seat: (i + 1).toString(),
                        }),
                    );
                } else if (char == '-') {
                    // Available seat
                    seats.push(
                        SeatingPlanSeat.create({
                            label: (i + 1).toString(),
                        }),
                    );
                } else if (char == ' ') {
                    // Hall
                    seats.push(
                        SeatingPlanSeat.create({
                            type: SeatType.Space,
                            label: '',
                        }),
                    );
                } else if (char == 'D') {
                    // Disabled person seat
                    seats.push(
                        SeatingPlanSeat.create({
                            label: (i + 1).toString(),
                            markings: [SeatMarkings.DisabledPerson],
                        }),
                    );
                } else {
                    throw new Error('Invalid character ' + char);
                }
            }

            for (const [i, char] of output.split('').entries()) {
                if (char == 'X') {
                    expectedResponse.push(
                        ReservedSeat.create({
                            section: 'm',
                            row: 'A',
                            seat: (i + 1).toString(),
                        }),
                    );
                }
            }

            const seatingPlan = SeatingPlan.create({
                sections: [
                    SeatingPlanSection.create({
                        id: 'm',
                        rows: [
                            SeatingPlanRow.create({
                                label: 'A',
                                seats,
                            }),
                        ],
                    }),
                ],
            });

            const adjusted = seatingPlan.adjustSeatsForBetterFit(selected, reserved);

            if (input === output) {
                // Nothing should have changed
                expect(adjusted).toBe(null);
            } else {
                expect(adjusted).toIncludeAllMembers(expectedResponse);
            }
        }

        test('Seats move to the left is needed', () => {
            expectAdjustedSeats('-XX-----', 'XX------');
            expectAdjustedSeats('-XXX----', 'XXX-----');
            expectAdjustedSeats('-XX-R---', 'XX--R---');

            expectAdjustedSeats('-XXX-', 'XXX--');

            expectAdjustedSeats('RR-X-RR', 'RRX--RR');
            expectAdjustedSeats('RR-XX-RR', 'RRXX--RR');
            expectAdjustedSeats('RR-XXX-RR', 'RRXXX--RR');

            expectAdjustedSeats('--  -XXX-  --', '--  XXX--  --');

            expectAdjustedSeats('--XXX-XX---', '--XXXXX----');
        });

        test('Seats remaing the same if needed', () => {
            expectAdjustedSeats('-XXR---', '-XXR---');
            expectAdjustedSeats('-XXX', '-XXX');
            expectAdjustedSeats('XXX-', 'XXX-');
            expectAdjustedSeats('XXX', 'XXX');

            expectAdjustedSeats('--XXX--', '--XXX--');
            expectAdjustedSeats('-RXXX-RR', '-RXXX-RR');
            expectAdjustedSeats('RR-XRR', 'RR-XRR');

            expectAdjustedSeats('--  XXX  --', '--  XXX  --');
            expectAdjustedSeats('--  XXX-  --', '--  XXX-  --');
            expectAdjustedSeats('--  -XXX  --', '--  -XXX  --');

            expectAdjustedSeats('--RRRRRXXXX-RRRRR', '--RRRRRXXXX-RRRRR');

            expectAdjustedSeats('--RRRRRXXXX--RRRRR', '--RRRRRXXXX--RRRRR');

            expectAdjustedSeats('--RRRRR--XXXX--RRRRR', '--RRRRR--XXXX--RRRRR');
        });

        test('Seats move to the right if needed', () => {
            expectAdjustedSeats('------X-', '-------X');
            expectAdjustedSeats('------XX-', '-------XX');
            expectAdjustedSeats('------XXX-', '-------XXX');

            expectAdjustedSeats('--  --XXX-  --', '--  ---XXX  --');

            expectAdjustedSeats('--  --XXX-RRR  --', '--  ---XXXRRR  --');
        });

        test('Disabled seats are ignored for optimal seat selection', () => {
            // A disabled seat directly adjacent to a selected seat: no left swap (would move X away from D)
            expectAdjustedSeats('RDX-', 'RDX-');
            expectAdjustedSeats('-DX-', '-DX-');
            expectAdjustedSeats('-XD-', '-XD-');

            // A 1-gap between selected seats and a disabled seat triggers a right swap
            expectAdjustedSeats('------X-D', '-------XD');
            expectAdjustedSeats('------XX-D', '-------XXD');

            // Selected seats on both sides of a disabled seat are independent groups
            expectAdjustedSeats('X-DX-', 'X-DX-');

            expectAdjustedSeats('-XXD--', '-XXD--');
            expectAdjustedSeats('-XXDX--', '-XXDX--');
        });

        test.each(Object.values(SeatMarkings))(
            'A chosen accessible seat (%s) is never moved to another seat',
            (marking) => {
                const createSeat = (label: string, markings: SeatMarkings[] = []) =>
                    SeatingPlanSeat.create({ label, markings });
                const seatingPlan = SeatingPlan.create({
                    sections: [
                        SeatingPlanSection.create({
                            id: 'm',
                            rows: [
                                SeatingPlanRow.create({
                                    label: 'A',
                                    seats: [
                                        createSeat('1'),
                                        createSeat('2', [marking]),
                                        createSeat('3'),
                                        createSeat('4'),
                                        createSeat('5'),
                                    ],
                                }),
                            ],
                        }),
                    ],
                });
                const selected = ReservedSeat.create({ section: 'm', row: 'A', seat: '2' });
                expect(seatingPlan.accessibility).toEqual([marking]);
                expect(seatingPlan.getAccessibility(selected)).toBe(marking);
                expect(seatingPlan.adjustSeatsForBetterFit([selected], [])).toBe(null);
            },
        );

        test.each([
            // Nobody else sits there yet, so every seat is as good as another one
            ['------X-', null],
            ['-XX-----', null],
            ['X------X', null],
            // The last seat stands next to the first one: no single seat is left between them
            ['-R----XX', 'XR-----X'],
            ['X-----XR', null],
            ['X-X-----', 'XX------'],
            // There is no better place
            ['XXXXXXX-', null],
            ['X-X-X-X-', null],
        ])('Around a whole circle: %s', (input, output) => {
            const labels = [...input].map((_, i) => (i + 1).toString());
            const section = SeatingPlanSection.create({
                id: 'm',
                rows: [
                    SeatingPlanRow.create({
                        seats: labels.map((label) => SeatingPlanSeat.create({ label })),
                    }),
                ],
            });
            const zone = SeatingMasterplanZone.create({
                sectionId: 'm',
                radius: 40,
                width: 2 * Math.PI * 40,
            });
            const seatingPlan = SeatingPlan.create({
                sections: [section],
                masterplan: SeatingMasterplan.create({ zones: [zone] }),
            });
            const getSeats = (text: string, char: string) =>
                labels
                    .filter((_, i) => text[i] === char)
                    .map((seat) => ReservedSeat.create({ section: 'm', row: '', seat }));
            const adjusted = seatingPlan.adjustSeatsForBetterFit(
                getSeats(input, 'X'),
                getSeats(input, 'R'),
            );
            const chosen = adjusted?.map((s) => s.seat).sort() ?? null;
            expect(chosen).toEqual(output && getSeats(output, 'X').map((s) => s.seat));
        });

        test.each([
            { categories: '11222', reserved: '1', selected: '3' },
            { categories: '1112', reserved: '', selected: '3' },
            // The empty seat at the start is not next to the last chosen seat
            { categories: '21111111222', reserved: '', selected: '29' },
        ])(
            'A seat is never moved to another category ($categories)',
            ({ categories, reserved, selected }) => {
                const createPlan = (categories: string) =>
                    SeatingPlan.create({
                        sections: [
                            SeatingPlanSection.create({
                                id: 'm',
                                rows: [
                                    SeatingPlanRow.create({
                                        label: 'A',
                                        seats: categories.split('').map((category, index) =>
                                            SeatingPlanSeat.create({
                                                label: (index + 1).toString(),
                                                category,
                                            }),
                                        ),
                                    }),
                                ],
                            }),
                        ],
                    });
                const createSeats = (seats: string) =>
                    seats
                        .split('')
                        .map((seat) => ReservedSeat.create({ section: 'm', row: 'A', seat }));
                const adjust = (plan: SeatingPlan) =>
                    plan.adjustSeatsForBetterFit(createSeats(selected), createSeats(reserved));

                expect(adjust(createPlan(categories))).toBe(null);
                expect(adjust(createPlan(categories.replaceAll('2', '1')))).not.toBe(null);
            },
        );

        test('Combination of multiple moves in the same row', () => {
            expectAdjustedSeats('-X-----X-', 'X-------X');

            expectAdjustedSeats('--RRRRR-XX---X-RRRRR-X-', '--RRRRRXX-----XRRRRRX--');
        });
    });

    describe('completeMasterplan', () => {
        const createSection = (id: string, seats: number) =>
            SeatingPlanSection.create({
                id,
                rows: [
                    SeatingPlanRow.create({
                        label: 'A',
                        seats: Array.from({ length: seats }, (_, i) =>
                            SeatingPlanSeat.create({ label: (i + 1).toString() }),
                        ),
                    }),
                ],
            });
        const createPlan = (sectionIds: string[]) =>
            SeatingPlan.create({
                sections: [
                    createSection('stalls', 3),
                    createSection('balcony', 3),
                    createSection('empty', 0),
                ],
                masterplan: SeatingMasterplan.create({
                    zones: sectionIds.map((sectionId) =>
                        SeatingMasterplanZone.create({ sectionId }),
                    ),
                }),
            });

        test('Customers only see the masterplan when every seat can be chosen on it', () => {
            expect(createPlan(['stalls']).completeMasterplan).toBe(null);
            const plan = createPlan(['stalls', 'balcony']);
            expect(plan.completeMasterplan).toBe(plan.masterplan);
            expect(SeatingPlan.create({}).completeMasterplan).toBe(null);
        });
    });

    test('A new category never gets the id of a deleted one', () => {
        const plan = SeatingPlan.create({});
        const deletedId = plan.getNewCategoryId();
        expect(deletedId).toHaveLength(8);
        expect(plan.getNewCategoryId()).not.toBe(deletedId);
    });

    test('An older app gets a narrow aisle with a whole width', () => {
        const seat = SeatingPlanSeat.create({ type: SeatType.Space, blockWidth: 0.6 });
        const decode = (version: number) =>
            SeatingPlanSeat.decode(new ObjectData(seat.encode({ version }), { version }));
        expect(decode(Version).blockWidth).toBe(0.6);
        expect(decode(433).blockWidth).toBe(1);
    });

    test('Older versions do not get the marking they can not read', () => {
        const seat = SeatingPlanSeat.create({
            label: '1',
            markings: [SeatMarkings.LimitedMobility],
        });
        const encode = (version: number) => seat.encode({ version }) as { m?: string[] };
        expect(encode(433).m ?? []).toEqual([]);
        expect(encode(434).m).toEqual(['lm']);
    });

    test('Older versions do not get show lights, which they can not read', () => {
        const masterplan = SeatingMasterplan.create({
            elements: [
                SeatingMasterplanElement.create({ id: 'stage' }),
                SeatingMasterplanElement.create({
                    id: 'lights',
                    type: SeatingMasterplanElementType.ShowLights,
                }),
            ],
        });
        const getIds = (version: number) =>
            SeatingMasterplan.decode(
                new ObjectData(masterplan.encode({ version }), { version }),
            ).elements.map((e) => e.id);
        expect(getIds(434)).toEqual(['stage']);
        expect(getIds(Version)).toEqual(['stage', 'lights']);
    });

    test('An older app does not get the table of a zone, and a zone of an older app has none', () => {
        const { version } = SeatingMasterplanZone.fields.find((f) => f.property === 'hasTable')!;
        const zone = SeatingMasterplanZone.create({ sectionId: 'table', hasTable: true });
        const decode = (version: number) =>
            SeatingMasterplanZone.decode(new ObjectData(zone.encode({ version }), { version }));
        expect(decode(version).hasTable).toBe(true);
        expect(zone.encode({ version: version - 1 })).not.toHaveProperty('hasTable');
        expect(decode(version - 1).hasTable).toBe(false);
    });

    test('A seat without a row is named after its zone and number', () => {
        const sections = ['Tafel 1', 'Tafel 2'].map((name) =>
            SeatingPlanSection.create({ id: name, name }),
        );
        const seatingPlan = SeatingPlan.create({ sections });
        const product = Product.create({ seatingPlanId: seatingPlan.id });
        const webshop = Webshop.create({
            meta: WebshopMetaData.create({ seatingPlans: [seatingPlan] }),
        });
        const getValues = (row: string) =>
            ReservedSeat.create({ section: 'Tafel 2', row, seat: '12' })
                .getName(webshop, product)
                .map((p) => p.value);
        expect(getValues('')).toEqual(['Tafel 2', '12']);
        expect(getValues('A')).toEqual(['Tafel 2', 'A', '12']);

        const seat = ReservedSeat.create({ section: 'Tafel 2', row: '', seat: '12' });
        expect(seat.getShortName(product)).toBe('12');
        // Not 'Tafel 212'
        expect(seat.getNameString(webshop, product)).toMatch(/Tafel 2\b.+\b12$/);
    });
});
