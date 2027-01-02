import type { BelcotaxJsonLine } from '@stamhoofd/structures';
import type { ValidateFunction } from 'ajv/dist/2020.js';
import { Ajv2020 } from 'ajv/dist/2020.js';

import deleteFicheSchema from './schemas/2026/delete-fiche.json' with { type: 'json' };
import fiche86Schema from './schemas/2026/fiche-86.json' with { type: 'json' };
import contactSchema from './schemas/2026/resource-contact.json' with { type: 'json' };
import organisationSchema from './schemas/2026/resource-organisation.json' with { type: 'json' };
import personSchema from './schemas/2026/resource-person.json' with { type: 'json' };

export type BelcotaxSchemaName = 'fiche86' | 'person' | 'organisation' | 'contact' | 'deleteFiche';

let validators: Record<BelcotaxSchemaName, ValidateFunction> | null = null;

function getValidators() {
    if (validators) {
        return validators;
    }
    // The schemas use FOD specific keywords (mask, unit, zoneType) and meta schemas that are not published.
    // multipleOf 0.01 fails on binary floats (33.33 / 0.01 = 3332.9999...), while the JSON text "33.33" is exact.
    const ajv = new Ajv2020({
        strict: false,
        validateFormats: false,
        allErrors: true,
        multipleOfPrecision: 9,
    });
    const compile = (schema: Record<string, unknown>) => {
        const withoutMetaSchema = { ...schema };
        delete withoutMetaSchema['$schema'];
        return ajv.compile(withoutMetaSchema);
    };
    validators = {
        fiche86: compile(fiche86Schema),
        person: compile(personSchema),
        organisation: compile(organisationSchema),
        contact: compile(contactSchema),
        deleteFiche: compile(deleteFicheSchema),
    };
    return validators;
}

/**
 * The schemas of FOD Financiën for income year 2026, so a line Belcotax would refuse never leaves Stamhoofd.
 */
export class BelcotaxSchemas {
    static isValid(schema: BelcotaxSchemaName, line: BelcotaxJsonLine): boolean {
        return getValidators()[schema](line) === true;
    }
}
