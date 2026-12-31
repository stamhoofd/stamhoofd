import { SeatingMasterplan, SeatingMasterplanZone, SeatingPlan, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, TranslatedString } from '@stamhoofd/structures';
import { expect, test } from 'vitest';

import { buildScene, seatKey } from './scene.ts';

function getRotation(blocks: { rotation: number; seats: number }[]) {
    const sections = blocks.map(({ seats }) => SeatingPlanSection.create({
        name: TranslatedString.create('Premium'),
        rows: [SeatingPlanRow.create({ label: 'A', seats: Array.from({ length: seats }, (_, i) => SeatingPlanSeat.create({ label: String(i + 1) })) })],
    }));
    const zones = blocks.map(({ rotation }, i) => SeatingMasterplanZone.create({ sectionId: sections[i].id, rotation }));
    const seatingPlan = SeatingPlan.create({ sections, masterplan: SeatingMasterplan.create({ zones }) });
    return Math.round(buildScene(seatingPlan, seatingPlan.masterplan!).zones[0].rotation / Math.PI * 180);
}

test('the view turns to the largest block of a zone, but not when its blocks stand around the stage', () => {
    expect(getRotation([{ rotation: 30, seats: 10 }, { rotation: 60, seats: 4 }])).toBe(30);
    expect(getRotation([{ rotation: 180, seats: 10 }, { rotation: 0, seats: 4 }])).toBe(0);
    // The largest one is beside the stage, the others are above and below it
    expect(getRotation([{ rotation: 180, seats: 6 }, { rotation: 0, seats: 7 }, { rotation: -90, seats: 12 }])).toBe(0);
});

test('seats with a slash in their label are not mixed up', () => {
    expect(seatKey('hall', '1', '2/3')).not.toBe(seatKey('hall', '1/2', '3'));
});
