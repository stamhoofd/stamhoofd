import { StringCompare } from '@stamhoofd/utility';

/** The words of a name in lowercase, without years and other numbers: `Toneel 2027` and `Toneel 2026` are the same. */
export function getNameWords(name: string) {
    return StringCompare.normalize(name).split(/[^\p{L}\p{N}]+/u).filter(word => word && !/\d/.test(word));
}
