/**
 * Rison: JSON with a syntax that stays readable in a URL. See https://github.com/Nanonid/rison.
 *
 * | JSON              | Rison           |
 * | ----------------- | --------------- |
 * | `{"a":1,"b":"x"}` | `(a:1,b:x)`     |
 * | `[1,"a b"]`       | `!(1,'a b')`    |
 * | `true` `false`    | `!t` `!f`       |
 * | `null`            | `!n`            |
 * | `""`              | `''`            |
 * | `"it's!"`         | `'it!'s!!'`     |
 *
 * A string is written without quotes when it does not start with `-` or a digit and contains none of
 * ` '!:(),*@`. Inside quotes, `!` escapes `'` and `!`.
 *
 * Two differences with the original rison.js:
 * - `$` is allowed in strings without quotes, so the operators of a filter (`$and`, `$eq`, ...) need no quotes.
 *   Browsers percent-encode `'` in a query string (`%27`), so every quote makes the URL harder to read.
 *   The decoder still reads standard Rison, where these strings have quotes.
 * - The encoder keeps the key order of objects instead of sorting the keys, so an object decodes with its keys
 *   in the same order.
 */

export type RisonValue =
    | string
    | number
    | boolean
    | null
    | RisonValue[]
    | { [key: string]: RisonValue };

const ID_OK = /^[^-0-9 '!:(),*@][^ '!:(),*@]*$/u;
const NEXT_ID = /[^-0-9 '!:(),*@][^ '!:(),*@]*/uy;
const NEXT_NUMBER = /-?\d+(?:\.\d+)?(?:e-?\d+)?/y;

export class RisonError extends Error {}

export function encodeRison(value: RisonValue): string {
    if (value === null) {
        return '!n';
    }
    if (value === true) {
        return '!t';
    }
    if (value === false) {
        return '!f';
    }
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            // Same as JSON.stringify
            return '!n';
        }
        // Rison has no '+' in exponents: 1e+21 is written as 1e21
        return String(value).replace('+', '');
    }
    if (typeof value === 'string') {
        if (value === '') {
            return `''`;
        }
        if (ID_OK.test(value)) {
            return value;
        }
        return `'` + value.replace(/['!]/g, '!$&') + `'`;
    }
    if (Array.isArray(value)) {
        return '!(' + value.map((v) => encodeRison(v)).join(',') + ')';
    }
    if (typeof value === 'object') {
        const parts: string[] = [];
        for (const [key, v] of Object.entries(value)) {
            if (v === undefined) {
                // Same as JSON.stringify
                continue;
            }
            parts.push(encodeRison(key) + ':' + encodeRison(v));
        }
        return '(' + parts.join(',') + ')';
    }
    throw new RisonError(`Cannot encode a value of type ${typeof value} as Rison`);
}

/**
 * Throws a RisonError when the text is not valid Rison.
 */
export function decodeRison(text: string): RisonValue {
    const parser = new RisonParser(text);
    const value = parser.readValue();
    if (parser.index !== text.length) {
        throw parser.error('Unexpected character');
    }
    return value;
}

class RisonParser {
    index = 0;

    constructor(private readonly text: string) {}

    error(message: string) {
        return new RisonError(`${message} at position ${this.index} of Rison text`);
    }

    readValue(): RisonValue {
        const c = this.text[this.index];
        if (c === undefined) {
            throw this.error('Unexpected end');
        }
        if (c === '!') {
            this.index++;
            const next = this.text[this.index++];
            switch (next) {
                case 't':
                    return true;
                case 'f':
                    return false;
                case 'n':
                    return null;
                case '(':
                    return this.readArray();
            }
            this.index--;
            throw this.error('Unknown ! value');
        }
        if (c === '(') {
            this.index++;
            return this.readObject();
        }
        if (c === `'`) {
            this.index++;
            return this.readQuotedString();
        }
        if (c === '-' || (c >= '0' && c <= '9')) {
            return this.readNumber();
        }
        return this.readId();
    }

    private readArray(): RisonValue[] {
        const result: RisonValue[] = [];
        if (this.text[this.index] === ')') {
            this.index++;
            return result;
        }
        while (true) {
            result.push(this.readValue());
            if (this.readSeparator()) {
                return result;
            }
        }
    }

    private readObject(): { [key: string]: RisonValue } {
        const result: { [key: string]: RisonValue } = {};
        if (this.text[this.index] === ')') {
            this.index++;
            return result;
        }
        while (true) {
            const key =
                this.text[this.index] === `'`
                    ? (this.index++, this.readQuotedString())
                    : this.readId();
            if (this.text[this.index] !== ':') {
                throw this.error('Expected :');
            }
            this.index++;
            // defineProperty, so a key such as __proto__ is stored as a normal key
            Object.defineProperty(result, key, {
                value: this.readValue(),
                enumerable: true,
                configurable: true,
                writable: true,
            });
            if (this.readSeparator()) {
                return result;
            }
        }
    }

    /**
     * Returns true at the end of an array or object, false when another item follows.
     */
    private readSeparator(): boolean {
        const c = this.text[this.index];
        if (c === ',') {
            this.index++;
            return false;
        }
        if (c === ')') {
            this.index++;
            return true;
        }
        throw this.error(c === undefined ? 'Unexpected end' : 'Expected , or )');
    }

    private readQuotedString(): string {
        let result = '';
        let start = this.index;
        while (true) {
            const c = this.text[this.index];
            if (c === undefined) {
                throw this.error('Unterminated string');
            }
            if (c === `'`) {
                result += this.text.slice(start, this.index);
                this.index++;
                return result;
            }
            if (c === '!') {
                const next = this.text[this.index + 1];
                if (next !== '!' && next !== `'`) {
                    throw this.error('Invalid ! escape in string');
                }
                result += this.text.slice(start, this.index) + next;
                this.index += 2;
                start = this.index;
                continue;
            }
            this.index++;
        }
    }

    private readNumber(): number {
        NEXT_NUMBER.lastIndex = this.index;
        const match = NEXT_NUMBER.exec(this.text);
        if (!match) {
            throw this.error('Invalid number');
        }
        this.index += match[0].length;
        return Number(match[0]);
    }

    private readId(): string {
        NEXT_ID.lastIndex = this.index;
        const match = NEXT_ID.exec(this.text);
        if (!match) {
            throw this.error(
                this.index >= this.text.length ? 'Unexpected end' : 'Unexpected character',
            );
        }
        this.index += match[0].length;
        return match[0];
    }
}
