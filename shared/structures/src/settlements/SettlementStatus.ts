export enum SettlementStatus {
    Paid = 'Paid',
    Pending = 'Pending',
    Failed = 'Failed',
    Canceled = 'Canceled',
}

export function getSettlementStatusName(status: SettlementStatus): string {
    switch (status) {
        case SettlementStatus.Paid:
            return $t('Uitbetaald');
        case SettlementStatus.Pending:
            return $t('In behandeling');
        case SettlementStatus.Failed:
            return $t('Mislukt');
        case SettlementStatus.Canceled:
            return $t('Geannuleerd');
    }
}
