import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import { AuditLogReplacement } from '../AuditLogReplacement.js';
import { Image } from './Image.js';

/** The icon somebody chose for something, such as a type of activities. Only one of the fields is set. */
export class CustomIcon extends AutoEncoder {
    static readonly maximumSvgLength = 100_000;

    /** Name of an icon in our icon set */
    @field({ decoder: StringDecoder, nullable: true })
    name: string | null = null;

    /** Markup of an svg that gets the chosen color. Only safe to draw with STSvgIcon or STThumbnail. */
    @field({ decoder: StringDecoder, nullable: true })
    svg: string | null = null;

    /** An image keeps its own colors */
    @field({ decoder: Image, nullable: true })
    image: Image | null = null;

    getDiffValue() {
        if (this.svg) {
            return AuditLogReplacement.longText(this.svg, $t('Ander icoon'));
        }
        return this.image?.getDiffValue() ?? this.name;
    }
}
