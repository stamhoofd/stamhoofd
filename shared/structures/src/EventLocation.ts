import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import { Address } from './addresses/Address.js';

export class EventLocation extends AutoEncoder {
    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: Address, nullable: true })
    address: Address | null = null;
}
