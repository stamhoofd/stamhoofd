import { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';

export enum CompanyLegalForm {
    /** VZW in Belgium, vereniging with full legal capacity in the Netherlands. */
    Association = 'Association',
    /** Not registered, so it has no company number. */
    UnincorporatedAssociation = 'UnincorporatedAssociation',
    Foundation = 'Foundation',
    /** Kerkgenootschap, which only exists in the Netherlands. */
    ReligiousOrganization = 'ReligiousOrganization',
    PrivateLimitedCompany = 'PrivateLimitedCompany',
    PublicLimitedCompany = 'PublicLimitedCompany',
    Cooperative = 'Cooperative',
    GeneralPartnership = 'GeneralPartnership',
    LimitedPartnership = 'LimitedPartnership',
    /** Maatschap, which has no legal personality. */
    CivilPartnership = 'CivilPartnership',
    SoleProprietorship = 'SoleProprietorship',
    /** For example a municipality or a public school. */
    PublicBody = 'PublicBody',
    Other = 'Other',
}

/** Who is behind a company. */
export type CompanyStakeholders = 'one-person' | 'directors' | 'directors-and-owners';

/** Words in the name of a company, without dots and in lowercase. */
const nameWords: [CompanyLegalForm, string[]][] = [
    [CompanyLegalForm.Association, ['vzw', 'ivzw', 'asbl', 'aisbl']],
    [CompanyLegalForm.Foundation, ['stichting', 'fondation']],
    [CompanyLegalForm.PrivateLimitedCompany, ['bv', 'bvba', 'srl', 'sprl']],
    [CompanyLegalForm.PublicLimitedCompany, ['nv']],
    [CompanyLegalForm.Cooperative, ['cvba', 'coöperatie', 'coöperatieve']],
    [CompanyLegalForm.GeneralPartnership, ['vof', 'snc']],
    [CompanyLegalForm.LimitedPartnership, ['commv', 'gcv']],
    [CompanyLegalForm.CivilPartnership, ['maatschap']],
];

/** The official abbreviations on documents such as invoices, which don't depend on the language of the user. */
const belgianAbbreviations = new Map<CompanyLegalForm, string>([
    [CompanyLegalForm.Association, 'VZW'],
    [CompanyLegalForm.PrivateLimitedCompany, 'BV'],
    [CompanyLegalForm.PublicLimitedCompany, 'NV'],
    [CompanyLegalForm.Cooperative, 'CV'],
    [CompanyLegalForm.GeneralPartnership, 'VOF'],
    [CompanyLegalForm.LimitedPartnership, 'CommV'],
]);

/** Words that only tell the legal form when we already know it: they can also mean something else. */
const ambiguousNameWords = new Map<CompanyLegalForm, string[]>([
    [CompanyLegalForm.PublicLimitedCompany, ['sa']],
    [CompanyLegalForm.Cooperative, ['cv', 'sc', 'scrl']],
    [CompanyLegalForm.LimitedPartnership, ['cv', 'scomm']],
]);

export class CompanyLegalFormHelper {
    static getName(form: CompanyLegalForm, country: Country): string {
        const isNetherlands = country === Country.Netherlands;
        switch (form) {
            case CompanyLegalForm.Association:
                return isNetherlands ? $t('%1PI') : $t('%aH9');
            case CompanyLegalForm.UnincorporatedAssociation:
                return isNetherlands ? $t('%aKr') : $t('%1CH');
            case CompanyLegalForm.Foundation:
                return $t('%aPG');
            case CompanyLegalForm.ReligiousOrganization:
                return $t('%aT2');
            case CompanyLegalForm.PrivateLimitedCompany:
                return $t('%aTD');
            case CompanyLegalForm.PublicLimitedCompany:
                return $t('%aS9');
            case CompanyLegalForm.Cooperative:
                return isNetherlands ? $t('%aHA') : $t('%aM3');
            case CompanyLegalForm.GeneralPartnership:
                return $t('%aKK');
            case CompanyLegalForm.LimitedPartnership:
                return $t('%aNv');
            case CompanyLegalForm.CivilPartnership:
                return $t('%aPJ');
            case CompanyLegalForm.SoleProprietorship:
                return $t('%aQB');
            case CompanyLegalForm.PublicBody:
                return $t('%aIk');
            case CompanyLegalForm.Other:
                return $t('%1JG');
        }
    }

    /** Null for a form that is written in full. */
    static getAbbreviation(form: CompanyLegalForm, country: Country): string | null {
        const isNetherlands = country === Country.Netherlands;
        switch (form) {
            case CompanyLegalForm.Association:
                return isNetherlands ? null : $t('%aH1');
            case CompanyLegalForm.PrivateLimitedCompany:
                return $t('%aLV');
            case CompanyLegalForm.PublicLimitedCompany:
                return $t('%aQz');
            case CompanyLegalForm.Cooperative:
                return isNetherlands ? null : $t('%aOB');
            case CompanyLegalForm.GeneralPartnership:
                return $t('%aRU');
            case CompanyLegalForm.LimitedPartnership:
                return isNetherlands ? $t('%aOB') : $t('%aPk');
            default:
                return null;
        }
    }

    /** The legal forms that exist in a country. */
    static getAll(country: Country): CompanyLegalForm[] {
        return Object.values(CompanyLegalForm).filter(
            (form) =>
                form !== CompanyLegalForm.ReligiousOrganization || country === Country.Netherlands,
        );
    }

    /**
     * Null when we don't know who is behind it, such as for a public body.
     */
    static getStakeholders(form: CompanyLegalForm): CompanyStakeholders | null {
        switch (form) {
            case CompanyLegalForm.SoleProprietorship:
                return 'one-person';
            case CompanyLegalForm.Association:
            case CompanyLegalForm.Foundation:
            case CompanyLegalForm.ReligiousOrganization:
            case CompanyLegalForm.UnincorporatedAssociation:
                return 'directors';
            case CompanyLegalForm.PublicBody:
            case CompanyLegalForm.Other:
                return null;
            default:
                return 'directors-and-owners';
        }
    }

    /**
     * Nobody owns an association, so its directors count as the owners.
     */
    static areDirectorsOwners(form: CompanyLegalForm): boolean {
        return (
            form === CompanyLegalForm.Association ||
            form === CompanyLegalForm.UnincorporatedAssociation
        );
    }

    /**
     * Most names contain the legal form, such as 'Ruimtereis VZW' or 'Ruimtereis B.V.'.
     */
    static guessFromName(name: string): CompanyLegalForm | null {
        const words = this.getWords(name);
        return (
            nameWords.find(([, candidates]) => candidates.some((c) => words.includes(c)))?.[0] ??
            null
        );
    }

    /**
     * Belgian companies have to mention their legal form after their name on documents such as invoices.
     * A form without an official abbreviation, such as a foundation, is almost always part of the name already.
     */
    static addToBelgianName(name: string, form: CompanyLegalForm | null): string {
        const abbreviation = form && belgianAbbreviations.get(form);
        if (
            !name ||
            !abbreviation ||
            this.guessFromName(name) ||
            this.getWords(name).some((word) => ambiguousNameWords.get(form)?.includes(word))
        ) {
            return name;
        }
        return `${name} ${abbreviation}`;
    }

    /**
     * Whether two names only differ in the way the legal form is written, or in spaces and punctuation.
     */
    static isSameName(a: string, b: string, form: CompanyLegalForm | null): boolean {
        const formWords = new Set([
            ...nameWords.filter(([other]) => other === form).flatMap(([, words]) => words),
            ...((form && ambiguousNameWords.get(form)) ?? []),
        ]);
        const [simpleA, simpleB] = [a, b].map((name) =>
            Formatter.slug(
                this.getWords(name)
                    .filter((word) => !formWords.has(word))
                    .join(''),
            ),
        );
        return simpleA === simpleB;
    }

    private static getWords(name: string): string[] {
        return name
            .toLowerCase()
            .replaceAll('.', '')
            .split(/[\s,()/-]+/);
    }
}
