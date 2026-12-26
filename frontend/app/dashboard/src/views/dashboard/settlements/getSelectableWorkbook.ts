import { SelectableColumn } from '@stamhoofd/frontend-excel-export/SelectableColumn';
import { SelectableSheet } from '@stamhoofd/frontend-excel-export/SelectableSheet';
import { SelectableWorkbook } from '@stamhoofd/frontend-excel-export/SelectableWorkbook';

export function getSelectableWorkbook() {
    return new SelectableWorkbook({
        sheets: [
            new SelectableSheet({
                id: 'settlements',
                name: $t('%Zj6'),
                description: $t('%aK6'),
                columns: [
                    ...getGeneralColumns(),
                    new SelectableColumn({
                        id: 'revenue',
                        name: $t('%aGz'),
                        description: $t('%aLG'),
                    }),
                    new SelectableColumn({
                        id: 'costs',
                        name: $t('%aI0'),
                        description: $t('%aHk'),
                    }),
                    new SelectableColumn({
                        id: 'amount',
                        name: $t('%1JL'),
                        description: $t('%aNo'),
                    }),
                    new SelectableColumn({
                        id: 'status',
                        name: $t('%1JM'),
                    }),
                    new SelectableColumn({
                        id: 'unexplainedAmount',
                        name: $t('%aIX'),
                        description: $t('%aNP'),
                        enabled: false,
                    }),
                    getExternalIdColumn(),
                ],
            }),
            new SelectableSheet({
                id: 'revenue',
                name: $t('%aGz'),
                description: $t('%aL1'),
                columns: getLineColumns(),
            }),
            new SelectableSheet({
                id: 'costs',
                name: $t('%aI0'),
                description: $t('%aKS'),
                columns: getLineColumns({ withInvoice: true }),
            }),
        ],
    });
}

function getLineColumns({ withInvoice = false } = {}) {
    return [
        ...getGeneralColumns(),
        new SelectableColumn({
            id: 'name',
            name: $t('%ZrF'),
        }),
        new SelectableColumn({
            id: 'description',
            name: $t('%aMW'),
        }),
        ...(withInvoice
            ? [
                    new SelectableColumn({
                        id: 'invoice',
                        name: $t('%1Zw'),
                        description: $t('%aSR'),
                    }),
                ]
            : []),
        new SelectableColumn({
            id: 'count',
            name: $t('%M4'),
        }),
        new SelectableColumn({
            id: 'price',
            name: $t('%1JL'),
        }),
        getExternalIdColumn(),
    ];
}

function getGeneralColumns() {
    return [
        new SelectableColumn({
            id: 'settledAt',
            name: $t('%7R'),
        }),
        new SelectableColumn({
            id: 'reference',
            name: $t('%J8'),
        }),
        new SelectableColumn({
            id: 'provider',
            name: $t('%wX'),
        }),
    ];
}

function getExternalIdColumn() {
    return new SelectableColumn({
        id: 'externalId',
        name: $t('%aQN'),
        description: $t('%aJl'),
        enabled: false,
    });
}
