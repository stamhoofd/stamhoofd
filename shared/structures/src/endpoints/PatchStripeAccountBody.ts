import {
    ArrayDecoder,
    AutoEncoder,
    EnumDecoder,
    field,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { PaymentMethod } from '../PaymentMethod.js';

/** Null for what doesn't change. */
export class PatchStripeAccountBody extends AutoEncoder {
    @field({ decoder: StringDecoder, nullable: true })
    displayName: string | null = null;

    /** All methods that have to be on. The others are turned off. */
    @field({ decoder: new ArrayDecoder(new EnumDecoder(PaymentMethod)), nullable: true })
    paymentMethods: PaymentMethod[] | null = null;
}
