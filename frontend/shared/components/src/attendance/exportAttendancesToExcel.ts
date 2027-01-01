import type { CellValue, XlsxTransformerConcreteColumn, XlsxTransformerConcreteSheet } from '@stamhoofd/excel-writer/core';
import { XlsxTransformer } from '@stamhoofd/excel-writer/core';
import { SheetJsWriterAdapter } from '@stamhoofd/frontend-excel-export/SheetJsWriterAdapter';
import type { AttendanceTotals, EventAttendanceResults } from '@stamhoofd/structures/attendance/Attendance.js';
import { Formatter } from '@stamhoofd/utility';
import { getResultStatus } from './attendanceStatus.ts';

type Person = { id: string; firstName: string; lastName: string };

/**
 * Downloads the summary and the timeline of the comparison, each as a sheet. Without the reasons: those can be about
 * someone's health.
 */
export async function exportAttendancesToExcel({ people, events, totals }: {
    people: Person[];
    events: EventAttendanceResults[];
    /** By member id. Members without access are missing, and stay empty. */
    totals: Map<string, AttendanceTotals>;
}) {
    const writer = new SheetJsWriterAdapter({
        fileName: Formatter.fileSlug($t('Aanwezigheden')) + '.xlsx',
        // Nobody who was excused is also an answer
        keepEmptyColumns: true,
    });

    try {
        const transformer = new XlsxTransformer(getAttendanceSheets(events, totals), writer);
        await transformer.init();
        await transformer.process(people);
        await writer.close();
    } catch (e) {
        await writer.abort();
        throw e;
    }
}

export function getAttendanceSheets(events: EventAttendanceResults[], totals: Map<string, AttendanceTotals>): XlsxTransformerConcreteSheet<Person, Person>[] {
    const names: XlsxTransformerConcreteColumn<Person>[] = [
        { id: 'firstName', name: $t('%1MT'), width: 20, getValue: ({ firstName }) => ({ value: firstName }) },
        { id: 'lastName', name: $t('%1MU'), width: 20, getValue: ({ lastName }) => ({ value: lastName }) },
    ];
    const total = (id: string, name: string, getValue: (totals: AttendanceTotals) => CellValue): XlsxTransformerConcreteColumn<Person> => ({
        id,
        name,
        width: 16,
        getValue: (person) => {
            const personTotals = totals.get(person.id);
            return personTotals ? getValue(personTotals) : { value: null };
        },
    });

    return [
        {
            id: 'summary',
            name: $t('Samenvatting'),
            columns: [
                ...names,
                total('present', $t('Aanwezig'), t => ({ value: t.present })),
                total('excused', $t('Verontschuldigd'), t => ({ value: t.excused })),
                total('absent', $t('Afwezig'), t => ({ value: t.absent })),
                total('total', $t('%2U'), t => ({ value: t.total })),
                total('percentage', $t('% aanwezig'), t => ({
                    value: t.total ? t.present / t.total : null,
                    style: { numberFormat: { formatCode: '0%' } },
                })),
            ],
        },
        {
            id: 'timeline',
            name: $t('Tijdlijn'),
            columns: [
                ...names,
                ...events.map((event): XlsxTransformerConcreteColumn<Person> => ({
                    id: event.id,
                    name: `${Formatter.dateNumber(event.startDate, true)} ${event.name}`,
                    width: 24,
                    getValue: ({ id }) => {
                        const result = event.results.get(id);
                        return { value: result ? getResultStatus(result).label : null };
                    },
                })),
            ],
        },
    ];
}
