import type { ListRowFields } from '#tables/classes/ListRow';
import { Formatter } from '@stamhoofd/utility';

/** One text for the fields startDate and endDate. */
export function getListPeriod<Row extends { startDate: Date; endDate: Date }>({ startDate, endDate }: Row, fields: ListRowFields<Row>): string {
    const showStart = fields.has('startDate');
    const showEnd = fields.has('endDate');
    if (showStart && showEnd) {
        return Formatter.dateRangeShort(startDate, endDate);
    }
    if (showStart) {
        return $t('%kR', { date: Formatter.dateShort(startDate) });
    }
    return showEnd ? $t('Tot {date}', { date: Formatter.dateShort(endDate) }) : '';
}
