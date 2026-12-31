import { AutoEncoder, BooleanDecoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { v4 as uuidv4 } from 'uuid';
import { TranslatedString } from '../TranslatedString.js';

export class WebshopField extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ ...NextVersion }))
    name = TranslatedString.create();

    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ ...NextVersion }))
    description = TranslatedString.create();

    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ ...NextVersion }))
    placeholder = TranslatedString.create();

    @field({ decoder: BooleanDecoder, version: 95 })
    required = true;
}

export class WebshopFieldAnswer extends AutoEncoder {
    @field({ decoder: WebshopField })
    field: WebshopField;

    @field({ decoder: StringDecoder })
    answer = '';

    validate() {
        if (this.field.required && this.answer.length === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'This field is required',
                human: $t('%tH'),
                field: 'answer',
            });
        }
    }
}
