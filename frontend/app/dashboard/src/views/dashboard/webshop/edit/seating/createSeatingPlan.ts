import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { SeatingMasterplan, SeatingMasterplanElement, seatingGridSize, SeatingPlan, SeatingPlanCategory, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, SeatType, TranslatedString } from '@stamhoofd/structures';

/** Only organizations with this feature can draw their hall on a masterplan. Customers always see the masterplan of a hall that has one. */
export const seatingMasterplanFeatureFlag = 'seating-masterplan';

/**
 * A new seating plan to start editing from: two rows with one seat, in front of the stage
 */
export function createSeatingPlan() {
    return SeatingPlan.create({
        name: '',
        categories: [
            SeatingPlanCategory.create({
                id: '0',
                name: TranslatedString.create($t('%v6')),
                price: 0,
            }),
        ],
        sections: [
            SeatingPlanSection.create({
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

/**
 * A masterplan with a stage. A new seating plan starts without zones, because these are drawn on the masterplan first.
 * The zones of an existing seating plan still have to be placed.
 */
export function createMasterplan(seatingPlan: SeatingPlan, isNew: boolean): AutoEncoderPatchType<SeatingPlan> {
    const stage = SeatingMasterplanElement.create({ width: 8 * seatingGridSize, height: 4 * seatingGridSize, label: TranslatedString.create($t('%a4K')), landmark: true });
    const patch = SeatingPlan.patch({ masterplan: SeatingMasterplan.create({ elements: [stage] }) });
    // Only the example has a stage between its rows, not a small zone that was already on a masterplan
    const hasStageRow = seatingPlan.sections[0]?.rows.at(-1)?.seats[0]?.isSpace;
    if (isNew && seatingPlan.sections.length === 1 && seatingPlan.seatCount <= 2 && hasStageRow) {
        patch.sections.addDelete(seatingPlan.sections[0].id);
    }
    return patch;
}
