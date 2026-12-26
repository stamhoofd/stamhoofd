import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';

export class RichText extends AutoEncoder {
    @field({ decoder: StringDecoder })
    html = '';

    @field({ decoder: StringDecoder })
    text = '';

    /**
     * An editor that was cleared leaves empty paragraphs behind in the html, so only the text is checked.
     */
    get isEmpty() {
        return this.text.trim().length === 0;
    }

    toString() {
        return this.text;
    }

    getDiffValue() {
        return this.text;
    }
}
