import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import { Formatter } from '@stamhoofd/utility';

export class RichText extends AutoEncoder {
    @field({ decoder: StringDecoder })
    html = '';

    @field({ decoder: StringDecoder })
    text = '';

    /**
     * Every line becomes a paragraph
     */
    static fromText(text: string): RichText {
        const html = text
            .split('\n')
            .map((line) => `<p>${Formatter.escapeHtml(line)}</p>`)
            .join('');
        return RichText.create({ text, html });
    }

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
