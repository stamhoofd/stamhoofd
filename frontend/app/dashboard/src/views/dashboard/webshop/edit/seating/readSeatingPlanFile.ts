import type { Decoder } from '@stamhoofd/common-encoding';
import { ObjectData, VersionBoxDecoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { SeatingPlan } from '@stamhoofd/structures';

import { withNewId } from './createSeatingPlan';
import { hasValidSizes } from './validateMasterplan.ts';

/**
 * Reads a .plan file that was exported from the seating plan editor. The seating plan gets a new id, so it can be
 * imported more than once.
 */
export async function readSeatingPlanFile(file: File): Promise<SeatingPlan> {
    const JSZip = (await import(/* webpackChunkName: "jszip" */ 'jszip')).default;
    let text: string | undefined;
    try {
        const zip = await JSZip.loadAsync(file);
        text = await zip.file('plan.json')?.async('string');
    } catch (e) {
        console.error(e);
        throw createImportError();
    }

    if (text === undefined) {
        throw new SimpleError({
            code: 'invalid_seating_plan',
            message: 'The file does not contain a seating plan',
            human: $t('%5b'),
        });
    }

    try {
        const { data } = new VersionBoxDecoder(SeatingPlan as Decoder<SeatingPlan>).decode(new ObjectData(JSON.parse(text), { version: 0 }));
        if (!hasValidSizes(data)) {
            throw new Error('The plan has an invalid size');
        }
        return withNewId(data);
    } catch (e) {
        console.error(e);
        throw createImportError();
    }
}

function createImportError() {
    return new SimpleError({
        code: 'invalid_seating_plan',
        message: 'Failed to read the seating plan',
        human: $t('%4A'),
    });
}
