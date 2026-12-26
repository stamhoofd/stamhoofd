export enum SettlementStatus {
    Paid = 'Paid',
    Pending = 'Pending',
    Failed = 'Failed',
    Canceled = 'Canceled',
}

export function getSettlementStatusName(status: SettlementStatus): string {
    switch (status) {
        case SettlementStatus.Paid:
            return $t('%ZkA');
        case SettlementStatus.Pending:
            return $t('%aSp');
        case SettlementStatus.Failed:
            return $t('%1D5');
        case SettlementStatus.Canceled:
            return $t('%gg');
    }
}
