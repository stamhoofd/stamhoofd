export type PaymentAccountStatus = {
    type: 'success' | 'pending' | 'warning' | 'error';
    /** Describes the badge for screen readers. */
    text: string;
};
