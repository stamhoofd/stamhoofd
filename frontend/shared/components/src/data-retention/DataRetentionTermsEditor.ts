import type { DataRetentionContext, DataRetentionSettings } from '@stamhoofd/structures';
import { DataRetentionKey, DataRetentionTerm, getDataRetentionTerm, getOwnDataRetentionTerm, validateDataRetentionTerms } from '@stamhoofd/structures';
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

    getChanges(): DataRetentionTerm[] {
        const stored = this.settings.getLookup();
        return [...this.changes]
            .filter(([key, months]) => getOwnDataRetentionTerm(key, stored) !== months)
            .map(([key, months]) => DataRetentionTerm.create({ key, months }));
    }

    /**
     * Whether a changed term now erases sooner. Those changes only take effect in the next plan.
     */
    hasShorterTerms(context: DataRetentionContext): boolean {
        const stored = this.settings.getLookup();
        return this.getChanges().some(({ key }) => {
            const before = getDataRetentionTerm(key, stored, context);
            const after = getDataRetentionTerm(key, this.lookup, context);
            return after !== null && (before === null || after < before);
        });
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
