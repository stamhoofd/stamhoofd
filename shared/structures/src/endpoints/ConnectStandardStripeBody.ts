import { ArrayDecoder, AutoEncoder, EnumDecoder, field } from '@stamhoofd/common-encoding';
import { PaymentMethod } from '../PaymentMethod.js';

export class ConnectStandardStripeBody extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(new EnumDecoder(PaymentMethod)) })
    paymentMethods: PaymentMethod[];
}
