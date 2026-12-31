import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    field,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { v4 as uuidv4 } from 'uuid';
import { TranslatedString } from '../TranslatedString.js';

export class Category extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ ...NextVersion }))
    name = TranslatedString.create();

    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ ...NextVersion }))
    description = TranslatedString.create();

    @field({ decoder: BooleanDecoder })
    enabled = true;

    @field({ decoder: new ArrayDecoder(StringDecoder) })
    productIds: string[] = [];
}
