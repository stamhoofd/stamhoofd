import { Reservation, ReservationCart } from '@stamhoofd/structures/reservations/Reservation.js';
import { getCart } from './cart.js';
import { createProof } from './tokens.js';

/** Every request of a visitor answers with the whole cart, because it has one timer. */
export async function getVisitorCart(saleId: string, sessionId: string): Promise<ReservationCart> {
    const { expiresIn, reservations } = await getCart(saleId, sessionId);
    return ReservationCart.create({
        expiresIn,
        reservations: await Promise.all(
            reservations.map(async ({ id, items }) =>
                Reservation.create({
                    id,
                    items,
                    proof: await createProof(saleId, id),
                }),
            ),
        ),
    });
}
