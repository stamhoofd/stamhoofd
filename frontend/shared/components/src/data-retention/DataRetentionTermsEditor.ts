import type { DataRetentionContext, DataRetentionSettings } from '@stamhoofd/structures';
import { DataRetentionKey, DataRetentionTerm, getDataRetentionReviewedLookupKey, getDataRetentionTerm, getOwnDataRetentionTerm, getReviewedDataRetentionTerm, validateDataRetentionTerms } from '@stamhoofd/structures';
import { shallowReactive } from 'vue';

/**
 * Keeps changed terms next to the stored terms until they are saved, e.g. while a group is being edited.
 * Only terms that differ from what is stored are returned as changes.
 */
export class DataRetentionTermsEditor {
    readonly settings: DataRetentionSettings;
    private readonly changes = shallowReactive(new Map<string, number | null>());

    constructor(settings: DataRetentionSettings) {
        this.settings = settings;
    }

    get lookup() {
        const stored = this.settings.getLookup();
        return (key: string) => (this.changes.has(key) ? this.changes.get(key) : stored(key));
    }

    /**
     * The term set on the key itself. Null means never, or for a child: it follows its parent.
     */
    getOwnTerm(key: string): number | null {
        return getOwnDataRetentionTerm(key, this.lookup);
    }

    getTerm(key: string, context: DataRetentionContext): number | null {
        return getDataRetentionTerm(key, this.lookup, context);
    }

    get membersTerm(): number | null {
        return getOwnDataRetentionTerm(DataRetentionKey.Members, this.lookup);
    }

    setOwnTerm(key: string, months: number | null) {
        this.changes.set(key, months);
    }

    /**
     * The term after last checked of the key. Null when there is none.
     */
    getReviewedTerm(key: string): number | null {
        return getReviewedDataRetentionTerm(key, this.lookup);
    }

    setReviewedTerm(key: string, months: number | null) {
        this.changes.set(getDataRetentionReviewedLookupKey(key), months);
    }

    /**
     * Both terms of a key are saved together, so a change of one also sends the other.
     */
    getChanges(): DataRetentionTerm[] {
        const stored = this.settings.getLookup();
        const keys = new Set([...this.changes.keys()].map(key => this.getBaseKey(key)));
        return [...keys]
            .map(key => DataRetentionTerm.create({ key, months: this.getOwnTerm(key), reviewedMonths: this.getReviewedTerm(key) }))
            .filter(term => getOwnDataRetentionTerm(term.key, stored) !== term.months || getReviewedDataRetentionTerm(term.key, stored) !== term.reviewedMonths);
    }

    private getBaseKey(key: string): string {
        const suffix = getDataRetentionReviewedLookupKey('');
        return key.endsWith(suffix) ? key.slice(0, -suffix.length) : key;
    }

    /**
     * Whether a changed term now erases sooner. Those changes only take effect in the next plan.
     */
    hasShorterTerms(context: DataRetentionContext): boolean {
        const stored = this.settings.getLookup();
        return this.getChanges().some(({ key, reviewedMonths }) => {
            const before = getDataRetentionTerm(key, stored, context);
            const after = getDataRetentionTerm(key, this.lookup, context);
            const reviewedBefore = getReviewedDataRetentionTerm(key, stored);
            return (after !== null && (before === null || after < before))
                || (reviewedMonths !== null && (reviewedBefore === null || reviewedMonths < reviewedBefore));
        });
    }

    /**
     * Whether one of the keys has its own term or a term after last checked shorter than the given months.
     * A key that only follows its parent is not counted.
     */
    hasOwnTermShorterThan(keys: string[], months: number): boolean {
        return keys.some((key) => {
            const own = this.getOwnTerm(key);
            const reviewed = this.getReviewedTerm(key);
            return (own !== null && own < months) || (reviewed !== null && reviewed < months);
        });
    }

    /**
     * A copy with the same changes, e.g. for a waiting list edited within its group: its changes only reach the group
     * with mergeInto, when the waiting list is saved.
     */
    copy(): DataRetentionTermsEditor {
        const copy = new DataRetentionTermsEditor(this.settings);
        for (const [key, months] of this.changes) {
            copy.changes.set(key, months);
        }
        return copy;
    }

    mergeInto(target: DataRetentionTermsEditor) {
        for (const [key, months] of this.changes) {
            target.changes.set(key, months);
        }
    }

    /**
     * Whether a term differs from the other editor, e.g. the copy taken when a waiting list was opened.
     */
    differsFrom(other: DataRetentionTermsEditor): boolean {
        const keys = new Set([...this.changes.keys(), ...other.changes.keys()]);
        const lookup = this.lookup;
        const otherLookup = other.lookup;
        return [...keys].some(key => lookup(key) !== otherLookup(key));
    }

    get hasChanges() {
        return this.getChanges().length > 0;
    }

    /**
     * Throws the same errors as the server, with the key as field.
     */
    validate(keys: string[], context: DataRetentionContext) {
        validateDataRetentionTerms(keys, this.lookup, context).throwIfNotEmpty();
    }
}
