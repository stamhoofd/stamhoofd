import { addDataRetentionMonths, getDataRetentionPeriod } from '#/index.ts';

describe('getDataRetentionPeriod', () => {
    test('Monthly periods follow calendar months in Belgian time', () => {
        // 31 December 23:30 UTC is already 1 January in Belgium
        const period = getDataRetentionPeriod(new Date('2026-12-31T23:30:00.000Z'), 1);
        expect(period.start).toEqual(new Date('2026-12-31T23:00:00.000Z'));
        expect(period.end).toEqual(new Date('2027-01-31T23:00:00.000Z'));
    });

    test('The end of a period is the start of the next one, also across daylight saving time', () => {
        const march = getDataRetentionPeriod(new Date('2027-03-15T12:00:00.000Z'), 1);
        expect(march.end).toEqual(new Date('2027-03-31T22:00:00.000Z'));
        expect(getDataRetentionPeriod(march.end, 1).start).toEqual(march.end);
    });

    test('Periods of 3 months are aligned to quarters', () => {
        const period = getDataRetentionPeriod(new Date('2027-05-20T12:00:00.000Z'), 3);
        expect(period.start).toEqual(new Date('2027-03-31T22:00:00.000Z'));
        expect(period.end).toEqual(new Date('2027-06-30T22:00:00.000Z'));
    });
});

describe('addDataRetentionMonths', () => {
    test('Clamps to the end of the month', () => {
        expect(addDataRetentionMonths(new Date('2026-08-30T22:00:00.000Z'), 6)).toEqual(
            new Date('2027-02-27T23:00:00.000Z'),
        );
    });
});
