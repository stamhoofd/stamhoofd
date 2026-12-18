import type { PrivateOrder, RecordSettings } from '@stamhoofd/structures';
import { Sorter } from '@stamhoofd/utility';
import { Column } from '#tables/classes/Column';

export function getOrderRecordColumn(record: RecordSettings) {
    return new Column<PrivateOrder, string | undefined>({
        id: 'record:' + record.id,
        legacyId: record.name.toString(),
        name: record.name.toString(),
        enabled: false,
        allowSorting: false,
        getValue: (order) => {
            const answer = order.data.recordAnswers.get(record.id);
            if (!answer) {
                return undefined;
            }
            return answer.stringValue;
        },
        format: v => v ? v : $t('%Rs'),
        compare: (a, b) => Sorter.byStringValue(b ?? '', a ?? ''),
        getStyle: price => price === undefined ? 'gray' : '',
        minimumWidth: 70,
        recommendedWidth: 150,
    });
}
