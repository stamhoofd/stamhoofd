/** Numbered when an order has more than one payment. */
export function getOrderPaymentTitle(payment: { price: number }, index: number, { length }: { length: number }): string {
    const title = payment.price >= 0 ? $t('%kP') : $t('%ZdS');
    return length > 1 ? `${title} ${index + 1}` : title;
}
