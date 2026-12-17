import {
    DataRetentionAction,
    DataRetentionKey,
    DataRetentionMemberField,
    DataRetentionObjectType,
    DataRetentionPlanCount,
    DataRetentionTerm,
    getDataRetentionMemberFieldKey,
} from '@stamhoofd/structures';

import { getDataRetentionPlanWarnings } from './DataRetentionPlanEmail.js';

const nationalRegisterNumberKey = getDataRetentionMemberFieldKey(
    DataRetentionMemberField.NationalRegisterNumber,
);

function row(action: DataRetentionAction, key: string | null, count: number) {
    return DataRetentionPlanCount.create({
        objectType: DataRetentionObjectType.Member,
        action,
        key,
        count,
    });
}

describe('getDataRetentionPlanWarnings', () => {
    const termNames = new Map([[nationalRegisterNumberKey, 'Rijksregisternummer']]);

    test('Warns about a shorter term and a much higher count than the previous plan', () => {
        const warnings = getDataRetentionPlanWarnings(
            {
                counts: [
                    row(DataRetentionAction.EraseData, nationalRegisterNumberKey, 34),
                    row(DataRetentionAction.Anonymize, DataRetentionKey.Members, 12),
                ],
                terms: [DataRetentionTerm.create({ key: nationalRegisterNumberKey, months: 24 })],
                termNames,
            },
            {
                counts: [row(DataRetentionAction.Anonymize, DataRetentionKey.Members, 10)],
                terms: [],
            },
        );
        expect(warnings).toEqual([
            'De termijn voor Rijksregisternummer werd verkort naar 2 jaar.',
            'Rijksregisternummer wissen: 34, tegenover 0 in het vorige plan.',
        ]);
    });

    test('Warns about a new or shorter term after last checked', () => {
        const counts = [row(DataRetentionAction.EraseData, nationalRegisterNumberKey, 3)];
        const previous = {
            counts,
            terms: [
                DataRetentionTerm.create({
                    key: nationalRegisterNumberKey,
                    months: 24,
                    reviewedMonths: 12,
                }),
            ],
        };
        const plan = (reviewedMonths: number | null) =>
            getDataRetentionPlanWarnings(
                {
                    counts,
                    terms: [
                        DataRetentionTerm.create({
                            key: nationalRegisterNumberKey,
                            months: 24,
                            reviewedMonths,
                        }),
                    ],
                    termNames,
                },
                previous,
            );
        expect(plan(6)).toEqual([
            'De termijn na laatst nagekeken voor Rijksregisternummer werd verkort naar 6 maanden.',
        ]);
        expect(plan(12)).toEqual([]);
        expect(plan(null)).toEqual([]);
    });

    test('Warns about a shorter term that a key inherits from its parent', () => {
        const events = DataRetentionPlanCount.create({
            objectType: DataRetentionObjectType.Registration,
            action: DataRetentionAction.Anonymize,
            key: DataRetentionKey.Events,
            count: 5,
        });
        const warnings = getDataRetentionPlanWarnings(
            {
                counts: [events],
                terms: [
                    DataRetentionTerm.create({ key: DataRetentionKey.Registrations, months: 36 }),
                ],
                termNames: new Map(),
            },
            { counts: [events], terms: [] },
        );
        expect(warnings).toEqual([
            'De termijn voor Inschrijvingen voor activiteiten werd verkort naar 3 jaar.',
        ]);
    });

    test('Compares anonymizing members as one row, also the members without registrations', () => {
        const warnings = getDataRetentionPlanWarnings(
            {
                counts: [
                    row(DataRetentionAction.Anonymize, DataRetentionKey.Members, 70),
                    row(DataRetentionAction.Anonymize, null, 60),
                ],
                terms: [],
                termNames,
            },
            {
                counts: [
                    row(DataRetentionAction.Anonymize, DataRetentionKey.Members, 100),
                    row(DataRetentionAction.Anonymize, null, 25),
                ],
                terms: [],
            },
        );
        // 130 against 125: no warning, although the members without registrations went from 25 to 60
        expect(warnings).toEqual([]);
    });

    test('Compares nothing for the first plan', () => {
        const warnings = getDataRetentionPlanWarnings(
            {
                counts: [row(DataRetentionAction.EraseData, nationalRegisterNumberKey, 500)],
                terms: [DataRetentionTerm.create({ key: nationalRegisterNumberKey, months: 24 })],
                termNames,
            },
            null,
        );
        expect(warnings).toEqual([]);
    });
});
