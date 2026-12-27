import { SeatingPlan, SeatingPlanCategory, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, SeatType } from '@stamhoofd/structures';

/**
 * A new seating plan to start editing from: two rows with one seat, in front of the stage
 */
export function createSeatingPlan() {
    return SeatingPlan.create({
        name: '',
        categories: [
            SeatingPlanCategory.create({
                id: '0',
                name: $t('%v6'),
                price: 0,
            }),
        ],
        sections: [
            SeatingPlanSection.create({
                name: '',
                rows: [
                    SeatingPlanRow.create({
                        label: 'B',
                        seats: [
                            SeatingPlanSeat.create({
                                label: '1',
                                category: '0',
                            }),
                        ],
                    }),
                    SeatingPlanRow.create({
                        label: 'A',
                        seats: [
                            SeatingPlanSeat.create({
                                label: '1',
                                category: '0',
                            }),
                        ],
                    }),
                    // Empty row
                    SeatingPlanRow.create({
                        seats: [],
                    }),
                    // Stage
                    SeatingPlanRow.create({
                        seats: [
                            SeatingPlanSeat.create({
                                label: $t('%a4K'),
                                grow: 1,
                                type: SeatType.Space,
                            }),
                        ],
                    }),
                ],
            }),
        ],
    });
}

/**
 * A copy to add to a webshop as a separate seating plan
 */
export function withNewId(seatingPlan: SeatingPlan) {
    return seatingPlan.patch({ id: SeatingPlan.create({}).id });
}
