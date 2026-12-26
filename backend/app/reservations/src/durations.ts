const minute = 60;

/** Fixed for every webshop, in seconds. */
export const durations = {
    /** Every change to the cart starts this again */
    cart: 10 * minute,
    /** A cart never keeps its stock longer than this, however often it changes */
    cartMaximum: 30 * minute,
    /** Time to try again after a failed payment */
    afterFailedPayment: 5 * minute,
    /** When nothing was released for longer than this, the service was down: all end times move up */
    outage: 30,
    /** How long a visitor can come back to the same cart */
    session: 30 * 24 * 60 * minute,
};
