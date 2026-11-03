import type { AutoEncoderPatchType, PartialWithoutMethods } from '@stamhoofd/common-encoding';
import { AutoEncoder, field, StringDecoder, AnyDecoder } from '@stamhoofd/common-encoding';

export class RichText extends AutoEncoder {
    @field({ decoder: StringDecoder })
    html = '';

    @field({ decoder: StringDecoder })
    text = '';

    /**
     * Empty for content stored before this field existed: the editor falls back to the html and fills
     * this on the next save, so nothing has to be migrated.
     */
    @field({ decoder: AnyDecoder, ...NextVersion })
    json: any = {};

    /**
     * An editor that was cleared leaves empty paragraphs behind in the html, so only the text is checked.
     */
    get isEmpty() {
        return this.text.trim().length === 0;
    }

    /**
     * Clients that don't know the json can change only the html. The editor prefers the json, so it can't stay behind.
     */
    override patch<T extends AutoEncoder>(
        this: T,
        patch:
            | PartialWithoutMethods<AutoEncoderPatchType<T>>
            | AutoEncoderPatchType<T>
            | T
            | PartialWithoutMethods<T>,
    ): this {
        const patched = super.patch(patch) as this;
        const { html, json } = patch as { html?: string; json?: unknown };
        if (html !== undefined && json === undefined) {
            patched.json = {};
        }
        return patched;
    }

    /**
     * The generated patch class does not inherit the patch method above, and merging two patches needs the same rule
     */
    static override patchType<T extends typeof AutoEncoder>(this: T) {
        const type = super.patchType<T>();
        type.prototype.patch = RichText.prototype.patch;
        return type;
    }

    toString() {
        return this.text;
    }

    getDiffValue() {
        return this.text;
    }
}
