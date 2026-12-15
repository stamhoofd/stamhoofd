/**
 * Compares decoded values recursively to produce audit entries. Only fields
 * present in an object patch participate, so omissions never imply removal.
 *
 * @module
 */

import type { Decoder, Field } from '@stamhoofd/common-encoding';
import { ArrayDecoder, AutoEncoder, EnumDecoder, getOptionalId, isPatchMap, SymbolDecoder } from '@stamhoofd/common-encoding';
import { AuditLogPatchItem, AuditLogPatchItemType, AuditLogReplacement, AuditLogReplacementType, getAuditLogEnumDecoderObject, getAuditLogEnumType, TranslatedString, Version } from '@stamhoofd/structures';
import { DataValidator, Formatter } from '@stamhoofd/utility';

/** Associates a field with a custom explanation for callers that dispatch changes themselves. */
export type PatchExplainer = {
    /** Field name used by the caller to select the handler. */
    key: string;
    /** Returns audit entries in display order, or an empty list to omit the change. */
    handler: (oldValue: unknown, value: unknown) => AuditLogPatchItem[];
};

/** Keep the receiver when calling optional hooks and check their results before use. */
function hasDiffHook<K extends 'getDiffName' | 'getDiffPutName' | 'getDiffValue' | 'transformForDiff'>(value: unknown, key: K): value is Record<K, () => unknown> {
    return typeof value === 'object' && value !== null && key in value && typeof Reflect.get(value, key) === 'function';
}

function getDiffEnumValue(enumObject: object | undefined, value: unknown): AuditLogReplacement | undefined {
    if (typeof value !== 'string' && typeof value !== 'number') {
        return undefined;
    }

    const enumType = enumObject ? getAuditLogEnumType(enumObject) : undefined;
    return enumType ? AuditLogReplacement.enum(enumType, value) : AuditLogReplacement.key(String(value));
}

/** An undefined enum patch leaves the field untouched, unlike an explicit null. */
function diffEnum(oldValue: unknown, value: unknown, key?: AuditLogReplacement, enumObject?: object): AuditLogPatchItem[] {
    if (oldValue === value) {
        return [];
    }

    if (value === undefined) {
        // Not altered
        return [];
    }

    return [
        AuditLogPatchItem.create({
            key,
            oldValue: getDiffEnumValue(enumObject, oldValue),
            value: getDiffEnumValue(enumObject, value),
        }).autoType(),
    ];
}

/** Include times to disambiguate dates, except for birthdays which are calendar dates. */
function diffDate(oldValue: unknown, value: unknown, key?: AuditLogReplacement): AuditLogPatchItem[] {
    if (!(oldValue instanceof Date) && oldValue !== null) {
        return [];
    }

    if ((!(value instanceof Date)) && value !== null) {
        return [];
    }

    if (oldValue?.getTime() === value?.getTime()) {
        return [];
    }
    let dno = oldValue ? Formatter.dateNumber(oldValue, true) : undefined;
    let dn = value ? Formatter.dateNumber(value, true) : undefined;

    if (dno && dn && (dno === dn || (Formatter.time(oldValue!) !== Formatter.time(value!))) && key?.toKey() !== 'birthDay') {
        // Add time
        dno += ' ' + Formatter.time(oldValue!);
        dn += ' ' + Formatter.time(value!);
    }

    return [
        AuditLogPatchItem.create({
            key,
            oldValue: dno ? AuditLogReplacement.string(dno) : undefined,
            value: dn ? AuditLogReplacement.string(dn) : undefined,
        }).autoType(),
    ];
}

function getDiffKey(autoEncoder: string): AuditLogReplacement;
function getDiffKey(autoEncoder: unknown): AuditLogReplacement | undefined;
function getDiffKey(autoEncoder: unknown): AuditLogReplacement | undefined {
    if (typeof autoEncoder === 'string') {
        if (DataValidator.isUuid(autoEncoder)) {
            return AuditLogReplacement.uuid(autoEncoder);
        }
        return AuditLogReplacement.key(autoEncoder);
    }
    return undefined;
}

/**
 * Prefer a display name over an array index or map key when labeling a change.
 */
function getDiffName(autoEncoder: unknown): AuditLogReplacement | null {
    if (typeof autoEncoder === 'string') {
        if (DataValidator.isUuid(autoEncoder)) {
            return AuditLogReplacement.uuid(autoEncoder);
        }
        return AuditLogReplacement.string(autoEncoder);
    }

    if (hasDiffHook(autoEncoder, 'getDiffName')) {
        const name = autoEncoder.getDiffName();
        if (typeof name === 'string') {
            return name ? AuditLogReplacement.string(name) : AuditLogReplacement.key('untitled');
        }
        if (name instanceof AuditLogReplacement) {
            return name;
        }
        if (name instanceof TranslatedString) {
            return AuditLogReplacement.string(name.toString());
        }
    }

    if (typeof autoEncoder === 'object' && autoEncoder !== null && 'name' in autoEncoder && typeof autoEncoder.name === 'string') {
        return autoEncoder.name ? AuditLogReplacement.string(autoEncoder.name) : AuditLogReplacement.key('untitled');
    }

    if (typeof autoEncoder === 'object' && autoEncoder !== null && 'name' in autoEncoder && autoEncoder.name instanceof TranslatedString) {
        return autoEncoder.name.toString() ? AuditLogReplacement.string(autoEncoder.name.toString()) : AuditLogReplacement.key('untitled');
    }
    return null;
}

/** Additions and removals can supply a label instead of listing individual fields. */
function getDiffPutValue(autoEncoder: unknown, key?: AuditLogReplacement): AuditLogReplacement | null {
    if (hasDiffHook(autoEncoder, 'getDiffPutName')) {
        const name = autoEncoder.getDiffPutName();
        if (typeof name === 'string') {
            return AuditLogReplacement.string(name);
        }
        if (name instanceof AuditLogReplacement) {
            return name;
        }
        if (name instanceof TranslatedString) {
            return AuditLogReplacement.string(name.toString());
        }
    }
    return getDiffValue(autoEncoder, key);
}

/** Return a comparable display value, or null to retain nested changes. */
function getDiffValue(autoEncoder: unknown, key?: AuditLogReplacement): AuditLogReplacement | null {
    if (typeof autoEncoder === 'string') {
        if (DataValidator.isUuid(autoEncoder)) {
            return AuditLogReplacement.uuid(autoEncoder);
        }

        // Is html
        if (autoEncoder.startsWith('<!DOCTYPE html>')) {
            return AuditLogReplacement.html(autoEncoder);
        }

        if (key && key?.lastValue() === 'status') {
            // Will be an enum
            return AuditLogReplacement.key(autoEncoder);
        }
        return AuditLogReplacement.string(autoEncoder);
    }

    if (typeof autoEncoder === 'symbol') {
        const name = Symbol.keyFor(autoEncoder);
        if (name) {
            return AuditLogReplacement.key(name);
        }
        return AuditLogReplacement.key('unknown');
    }

    if (typeof autoEncoder === 'number') {
        const k = key?.lastValue();
        if (k && (k.toLowerCase().includes('price') || k.toLowerCase().includes('fee'))) {
            return AuditLogReplacement.string(Formatter.price(autoEncoder));
        }
        return AuditLogReplacement.string(Formatter.integer(autoEncoder));
    }

    if (autoEncoder instanceof Date) {
        return AuditLogReplacement.string(Formatter.dateTime(autoEncoder, true, true));
    }

    if (autoEncoder === true) {
        return AuditLogReplacement.key('on');
    }

    if (autoEncoder === false) {
        return AuditLogReplacement.key('off');
    }

    if (hasDiffHook(autoEncoder, 'getDiffValue')) {
        const name = autoEncoder.getDiffValue();
        if (typeof name === 'string') {
            return AuditLogReplacement.string(name);
        }
        if (name instanceof AuditLogReplacement) {
            return name;
        }
        if (name instanceof TranslatedString) {
            return AuditLogReplacement.string(name.toString());
        }
    }

    return null;
}

function findOriginalById(id: unknown, oldArray: unknown[]): unknown | null {
    return id ? oldArray.find(v => getId(v) === id) : null;
}

function findOriginalIndexById(id: unknown, oldArray: unknown[]): number {
    return id ? oldArray.findIndex(v => getId(v) === id) : -1;
}

/** Without a scalar identity, match by serialized content using the current encoding version. */
function getId(object: unknown): string | number | null {
    const id = getOptionalId(object);
    if (typeof id !== 'string' && typeof id !== 'number') {
        if (object instanceof AutoEncoder) {
            const encoded = object.encode({ version: Version });
            return JSON.stringify(encoded);
        }
        return JSON.stringify(object);
    }
    return id;
}

function findOriginal(put: unknown, oldArray: unknown[]): unknown | null {
    return findOriginalById(getId(put), oldArray);
}

function findIndex(put: unknown, oldArray: unknown[]): number {
    return findOriginalIndexById(getId(put), oldArray);
}

/** Visit new items first, then removals. A removal suppresses reorder reporting because it shifts indices. */
function diffArray(oldValue: unknown, value: unknown, key?: AuditLogReplacement): AuditLogPatchItem[] {
    if (!Array.isArray(oldValue) || !Array.isArray(value)) {
        // Not supported
        return [];
    }
    const items: AuditLogPatchItem[] = [];

    // Search for puts
    let orderChanged = false;
    let added = 0;
    for (const [index, newItem] of value.entries()) {
        const originalIndex = findIndex(newItem, oldValue);

        if (originalIndex === -1) {
            // Has been added
            items.push(...diffUnknown(
                null,
                newItem,
                (getDiffName(newItem) || AuditLogReplacement.key('item')).prepend(key),
            ));
            added++;
        } else {
            // Has been overwritten
            const original: unknown = oldValue[originalIndex];
            items.push(...diffUnknown(
                original,
                newItem,
                (getDiffName(original) || getDiffName(newItem) || AuditLogReplacement.key('item')).prepend(key),
            ));

            if ((index - added) !== originalIndex) {
                // Order has changed
                orderChanged = true;
            }
        }
    }

    // Search for deletes
    for (const original of oldValue) {
        const newItem = findOriginal(original, value);
        if (!newItem) {
            // Has been deleted
            items.push(...diffUnknown(
                original,
                null,
                (getDiffName(original) || AuditLogReplacement.key('item')).prepend(key),
            ));

            orderChanged = false; // ignore order changed as delete will have set it to true
        }
    }

    if (orderChanged) {
        // Check if order has changed
        items.push(
            AuditLogPatchItem.create({
                key,
                type: AuditLogPatchItemType.Reordered,
            }),
        );
    }
    // Not supported
    return items;
};

/** Missing string keys count as removals only for full maps, never for patch maps. */
function diffMap(oldValue: unknown, value: unknown, key?: AuditLogReplacement): AuditLogPatchItem[] {
    if (!(value instanceof Map)) {
        // Not supported
        return [];
    }
    if (!(oldValue instanceof Map) && oldValue !== undefined && oldValue !== null) {
        // Not supported
        return [];
    }

    const items: AuditLogPatchItem[] = [];
    const isPatch = isPatchMap(value);

    for (const [k, v] of value.entries()) {
        if (typeof k !== 'string') {
            // Not supported
            continue;
        }
        const original: unknown = oldValue?.get(k);

        if (v === null && isPatch) {
            // Delete
            if (original) {
                items.push(
                    ...diffUnknown(
                        original,
                        null,
                        (getDiffName(original) || getDiffKey(k)).prepend(key),
                    ),
                );
            }
            continue;
        }

        // Changed
        items.push(
            ...diffUnknown(
                original,
                v,
                (getDiffName(original) || getDiffName(v) || getDiffKey(k)).prepend(key),
            ),
        );
    }

    if (!isPatch && oldValue) {
        // Loop old values
        for (const [k, v] of oldValue.entries()) {
            if (typeof k !== 'string') {
                // Not supported
                continue;
            }

            if (value.has(k)) {
                continue;
            }

            items.push(
                ...diffUnknown(
                    v,
                    null,
                    (getDiffName(v) || getDiffKey(k)).prepend(key),
                ),
            );
        }
    }

    return items;
}

/**
 * Calls an object's `transformForDiff()` once, returning its result as-is, or
 * returns the input itself if there is no hook. Narrow the result before using it.
 *
 * @throws Propagates errors from the hook.
 */
export function transformValueForDiff(value: unknown): unknown {
    if (hasDiffHook(value, 'transformForDiff')) {
        return value.transformForDiff();
    }
    return value;
}

/** Compare projections first. Comparable display values supersede nested field changes. */
function diffUnknown(oldValue: unknown, value: unknown, key?: AuditLogReplacement): AuditLogPatchItem[] {
    oldValue = transformValueForDiff(oldValue);
    value = transformValueForDiff(value);

    if (oldValue === value) {
        return [];
    }

    if ((oldValue === null || oldValue === undefined) && (value === null || value === undefined)) {
        // Both removed
        return [];
    }

    if (Array.isArray(oldValue) && Array.isArray(value)) {
        return diffArray(oldValue, value, key);
    }

    if (value instanceof Map && (oldValue instanceof Map || oldValue === null || oldValue === undefined)) {
        return diffMap(oldValue, value, key);
    }

    if ((value instanceof Date || value === null) && (oldValue instanceof Date || oldValue === null) && (oldValue !== null || value !== null)) {
        return diffDate(oldValue, value, key);
    }

    if ((oldValue === null || oldValue === undefined) && (value !== null && value !== undefined)) {
        // Simplify addition
        return [
            AuditLogPatchItem.create({
                key,
                value: getDiffPutValue(value, key) || undefined,
                type: AuditLogPatchItemType.Added,
            }),
        ];
    }

    if ((oldValue !== null && oldValue !== undefined) && (value === null || value === undefined)) {
        return [
            AuditLogPatchItem.create({
                key,
                oldValue: getDiffPutValue(oldValue, key) || undefined,
                type: AuditLogPatchItemType.Removed,
            }),
        ];
    }

    const items = diffObject(oldValue, value, key);
    let v = getDiffValue(value, key);
    let ov = getDiffValue(oldValue, key);

    if (oldValue !== undefined && oldValue !== null && value !== undefined && value !== null && getDiffValue(value, key) && items.length === 0 && value instanceof AutoEncoder && value.isPatch()) {
        return [
            AuditLogPatchItem.create({
                key,
                value: v || undefined,
                oldValue: ov || undefined,
                type: AuditLogPatchItemType.Changed,
            }),
        ];
    }

    if (v && ov) {
        // Simplify change
        if (v.toKey() === ov.toKey()) {
            v = null;
            ov = null;

            // if (items.length === 0) {
            // Probably no change
            return [];
            // }
        }

        return [
            AuditLogPatchItem.create({
                key,
                value: v || undefined,
                oldValue: ov || undefined,
                type: AuditLogPatchItemType.Changed,
            }),
        ];
    }
    return items;
};

/**
 * Preserve enum metadata for display. Only null permits fallback; an empty list is final.
 */
function diffDecoder(decoder: Decoder<unknown>, oldValue: unknown, value: unknown, key?: AuditLogReplacement): AuditLogPatchItem[] | null {
    if (decoder instanceof EnumDecoder) {
        return diffEnum(oldValue, value, key, getAuditLogEnumDecoderObject(decoder));
    }

    if (decoder instanceof SymbolDecoder) {
        if (decoder.decoder instanceof EnumDecoder) {
            return diffEnum(oldValue, value, key, getAuditLogEnumDecoderObject(decoder.decoder));
        }
    }

    if (decoder instanceof ArrayDecoder) {
        if (decoder.decoder instanceof EnumDecoder) {
            // Map values to keys
            const enumType = getAuditLogEnumType(getAuditLogEnumDecoderObject(decoder.decoder));
            const items = diffArray(oldValue, value, key);

            for (const item of items) {
                if (item.oldValue) {
                    if (enumType) {
                        item.oldValue.type = AuditLogReplacementType.Enum;
                        item.oldValue.id = enumType;
                    } else if (!item.oldValue.type) {
                        item.oldValue.type = AuditLogReplacementType.Key;
                    }
                }
                if (item.value) {
                    if (enumType) {
                        item.value.type = AuditLogReplacementType.Enum;
                        item.value.id = enumType;
                    } else if (!item.value.type) {
                        item.value.type = AuditLogReplacementType.Key;
                    }
                }

                // If item.key is an array that ends with a 'value', also change it
                if (item.key.type === AuditLogReplacementType.Array) {
                    const lastKeyItem = item.key.values[item.key.values.length - 1];
                    if (enumType) {
                        lastKeyItem.type = AuditLogReplacementType.Enum;
                        lastKeyItem.id = enumType;
                    } else if (!lastKeyItem.type) {
                        lastKeyItem.type = AuditLogReplacementType.Key;
                    }
                } else {
                    if (enumType && (!key || item.key.toKey() !== key.toKey())) {
                        item.key.type = AuditLogReplacementType.Enum;
                        item.key.id = enumType;
                    } else if (!item.key.type) {
                        item.key.type = AuditLogReplacementType.Key;
                    }
                }
            }
            return items;
        }

        return diffArray(oldValue, value, key);
    }

    return null;
}

/**
 * Prefer the field decoder over runtime inspection when it recognizes the change.
 */
function diffField(field: Field<unknown>, oldValue: unknown, value: unknown, key?: AuditLogReplacement): AuditLogPatchItem[] {
    const items = diffDecoder(field.decoder, oldValue, value, key);
    if (items) {
        return items;
    }

    return diffUnknown(oldValue, value, key);
}

/** Walk only enumerable patch keys. Identity and undeclared AutoEncoder fields are not edits. */
function diffObject(original: unknown, patch: unknown, rootKey?: AuditLogReplacement): AuditLogPatchItem[] {
    if (typeof patch !== 'object' || patch === null) {
        return [];
    }

    if (original && typeof original !== 'object') {
        return [];
    }

    const items: AuditLogPatchItem[] = [];

    for (const key in patch) {
        if (key === 'id') {
            continue;
        }

        const oldValue: unknown = original === null || original === undefined
            ? null
            : Reflect.get(typeof original === 'object' ? original : Object(original), key, original) ?? null;
        const value: unknown = Reflect.get(patch, key);

        if (!(patch instanceof AutoEncoder) && !(oldValue instanceof AutoEncoder)) {
            // try manual without type information
            items.push(...diffUnknown(oldValue, value, getDiffKey(key).prepend(rootKey)));
            continue;
        }

        const field = original instanceof AutoEncoder
            ? original.static.latestFields.find(f => f.property === key)
            : (
                    patch instanceof AutoEncoder
                        ? patch.static.latestFields.find(f => f.property === key)
                        : null
                );

        if (!field) {
            // Ignore: probably an internal field
            continue;
        }

        items.push(...diffField(field, oldValue, value, getDiffKey(key).prepend(rootKey)));
    }
    return items;
}

/** Describes changes for display in audit logs without applying them. */
export class ObjectDiffer {
    /**
     * Compare an original value with an updated value or partial object.
     * Omitted object fields and `id` are ignored. Supply complete arrays with
     * unique, truthy IDs for reliable matching. Use acyclic values and pure hooks.
     *
     * @param oldValue - Original value before the edit.
     * @param value - Updated value or partial object. Use `null` to clear a field.
     * @param key - Optional prefix for field paths, also used for display formatting.
     * @param decoder - Optional metadata for enum and array comparisons; inputs are already decoded.
     * @returns Entries in traversal order, or an empty list for no visible changes.
     * @throws Propagates hook and serialization errors without returning partial entries.
     */
    static diff(oldValue: unknown, value: unknown, key?: AuditLogReplacement, decoder?: Decoder<unknown>): AuditLogPatchItem[] {
        if (decoder) {
            const items = diffDecoder(decoder, oldValue, value, key);
            if (items) {
                return items;
            }
        }

        return diffUnknown(oldValue, value, key);
    }
}
