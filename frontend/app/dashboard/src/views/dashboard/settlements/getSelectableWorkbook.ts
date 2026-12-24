import { SelectableColumn } from '@stamhoofd/frontend-excel-export/SelectableColumn';
import { SelectableSheet } from '@stamhoofd/frontend-excel-export/SelectableSheet';
import { SelectableWorkbook } from '@stamhoofd/frontend-excel-export/SelectableWorkbook';

export function getSelectableWorkbook() {
    return new SelectableWorkbook({
        sheets: [
            new SelectableSheet({
                id: 'settlements',
                name: $t('Uitbetalingen'),
                columns: [
                    new SelectableColumn({
                        id: 'settledAt',
                        name: $t('Datum'),
                    }),
                    new SelectableColumn({
                        id: 'reference',
                        name: $t('Mededeling'),
                    }),
                    new SelectableColumn({
                        id: 'provider',
                        name: $t('Betaalprovider'),
                    }),
                    new SelectableColumn({
                        id: 'amount',
                        name: $t('Bedrag'),
                    }),
                    new SelectableColumn({
                        id: 'status',
                        name: $t('Status'),
                    }),
                    new SelectableColumn({
                        id: 'unexplainedAmount',
                        name: $t('Verschil'),
                        description: $t('Het deel van het uitbetaalde bedrag dat niet overeenkomt met de opbrengsten en kosten in deze uitbetaling.'),
                        enabled: false,
                    }),
                    new SelectableColumn({
                        id: 'externalId',
                        name: $t('ID bij betaalprovider'),
                        description: $t('Hiermee vind je de uitbetaling terug bij Mollie of Stripe.'),
                        enabled: false,
                    }),
                ],
            }),
        ],
    });
}
