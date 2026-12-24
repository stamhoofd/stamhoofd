import { SelectableColumn } from '@stamhoofd/frontend-excel-export/SelectableColumn';
import { SelectableSheet } from '@stamhoofd/frontend-excel-export/SelectableSheet';
import { SelectableWorkbook } from '@stamhoofd/frontend-excel-export/SelectableWorkbook';

export function getSelectableWorkbook() {
    return new SelectableWorkbook({
        sheets: [
            new SelectableSheet({
                id: 'settlements',
                name: $t('Uitbetalingen'),
                description: $t('Dit werkblad bevat één rij per uitbetaling, met de totale opbrengsten en kosten.'),
                columns: [
                    ...getGeneralColumns(),
                    new SelectableColumn({
                        id: 'revenue',
                        name: $t('Opbrengsten'),
                        description: $t('Het totaal van alle opbrengsten in de uitbetaling.'),
                    }),
                    new SelectableColumn({
                        id: 'costs',
                        name: $t('Kosten'),
                        description: $t('Het totaal van alle ingehouden kosten, als positief bedrag.'),
                    }),
                    new SelectableColumn({
                        id: 'amount',
                        name: $t('Bedrag'),
                        description: $t('Het uitbetaalde bedrag.'),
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
                    getExternalIdColumn(),
                ],
            }),
            new SelectableSheet({
                id: 'revenue',
                name: $t('Opbrengsten'),
                description: $t('Dit werkblad bevat de opbrengsten van elke uitbetaling, opgeteld per soort en betaalmethode.'),
                columns: getLineColumns(),
            }),
            new SelectableSheet({
                id: 'costs',
                name: $t('Kosten'),
                description: $t('Dit werkblad bevat de ingehouden kosten van elke uitbetaling, opgeteld per soort, betaalmethode en factuur.'),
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
            name: $t('Omschrijving'),
        }),
        new SelectableColumn({
            id: 'description',
            name: $t('Toelichting'),
        }),
        ...(withInvoice
            ? [
                    new SelectableColumn({
                        id: 'invoice',
                        name: $t('Factuur'),
                        description: $t('Het nummer van de factuur waarop de kosten staan. Leeg als er (nog) geen factuur bekend is.'),
                    }),
                ]
            : []),
        new SelectableColumn({
            id: 'count',
            name: $t('Aantal'),
        }),
        new SelectableColumn({
            id: 'price',
            name: $t('Bedrag'),
        }),
        getExternalIdColumn(),
    ];
}

function getGeneralColumns() {
    return [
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
    ];
}

function getExternalIdColumn() {
    return new SelectableColumn({
        id: 'externalId',
        name: $t('ID bij betaalprovider'),
        description: $t('Hiermee vind je de uitbetaling terug bij Mollie of Stripe.'),
        enabled: false,
    });
}
