import { RateLimiter } from '@stamhoofd/models';

/**
 * Limits how many UiTPAS numbers one address can check, so nobody can try numbers to find out which passes have a social
 * tariff. A ticket desk or school shares one address, so this is higher than what one visitor needs. Every number counts
 * at least twice: when it is added to the cart and when the order is placed.
 */
export const uitpasNumberIPLimiter = new RateLimiter({
    limits: [
        {
            limit: 400,
            duration: 15 * 60 * 1000,
        },
        {
            limit: 1000,
            duration: 60 * 60 * 1000,
        },
    ],
});
