import { Country } from '@stamhoofd/types/Country';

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

export class CompanyLegalFormHelper {
    static getName(form: CompanyLegalForm, country: Country): string {
        const isNetherlands = country === Country.Netherlands;
        switch (form) {
            case CompanyLegalForm.Association:
                return isNetherlands ? $t('Vereniging') : $t('Vereniging zonder winstoogmerk');
            case CompanyLegalForm.UnincorporatedAssociation:
                return isNetherlands ? $t('Informele vereniging') : $t('Feitelijke vereniging');
            case CompanyLegalForm.Foundation:
                return $t('Stichting');
            case CompanyLegalForm.ReligiousOrganization:
                return $t('Kerkgenootschap');
            case CompanyLegalForm.PrivateLimitedCompany:
                return $t('Besloten vennootschap');
            case CompanyLegalForm.PublicLimitedCompany:
                return $t('Naamloze vennootschap');
            case CompanyLegalForm.Cooperative:
                return isNetherlands ? $t('Coöperatie') : $t('Coöperatieve vennootschap');
            case CompanyLegalForm.GeneralPartnership:
                return $t('Vennootschap onder firma');
            case CompanyLegalForm.LimitedPartnership:
                return $t('Commanditaire vennootschap');
            case CompanyLegalForm.CivilPartnership:
                return $t('Maatschap');
            case CompanyLegalForm.SoleProprietorship:
                return $t('Eenmanszaak');
            case CompanyLegalForm.PublicBody:
                return $t('Overheid of openbare instelling');
            case CompanyLegalForm.Other:
                return $t('Andere');
        }
    }

    /** Null for a form that is written in full. */
    static getAbbreviation(form: CompanyLegalForm, country: Country): string | null {
        const isNetherlands = country === Country.Netherlands;
        switch (form) {
            case CompanyLegalForm.Association:
                return isNetherlands ? null : $t('VZW');
            case CompanyLegalForm.PrivateLimitedCompany:
                return $t('BV');
            case CompanyLegalForm.PublicLimitedCompany:
                return $t('NV');
            case CompanyLegalForm.Cooperative:
                return isNetherlands ? null : $t('CV');
            case CompanyLegalForm.GeneralPartnership:
                return $t('VOF');
            case CompanyLegalForm.LimitedPartnership:
                return isNetherlands ? $t('CV') : $t('CommV');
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
     */
    static addToBelgianName(name: string, form: CompanyLegalForm | null): string {
        const abbreviation = form && belgianAbbreviations.get(form);
        if (
            !name ||
            !abbreviation ||
            this.guessFromName(name) ||
            this.getWords(name).includes(abbreviation.toLowerCase())
        ) {
            return name;
        }
        return `${name} ${abbreviation}`;
    }

    private static getWords(name: string): string[] {
        return name
            .toLowerCase()
            .replaceAll('.', '')
            .split(/[\s,()]+/);
    }
}
