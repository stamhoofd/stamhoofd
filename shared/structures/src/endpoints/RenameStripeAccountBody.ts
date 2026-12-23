import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';

export class RenameStripeAccountBody extends AutoEncoder {
    @field({ decoder: StringDecoder })
    displayName: string;
}
