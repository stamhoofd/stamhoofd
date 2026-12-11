import { parsePrintedDate, readDatedLabelledValue, readInlineLabelledValue, readLabelledValue, readMarkerDate, readValueOnNextLine } from '@stamhoofd/pdf-parse';
import { readJudicialRecordExtractUrl } from './judicialRecordExtractUrl.js';

interface JudicialRecordWording {
    /** The title of the document, on a line of its own. It is what says which language an extract is in. */
    heading: string;

    /** What the fields are printed behind, as a list of accepted spellings each. */
    labels: {
        lastName: readonly string[];
        firstName: readonly string[];
        birthDay: readonly string[];
        /** Printed in the header, next to the reference and the subject, not on a line of its own. */
        documentDate: readonly string[];
        /** The value sits on the line below the label. */
        purpose: readonly string[];
        /**
         * The sentence an extract closes with, with the url on the line below. The date sits inside
         * the label, so the wording is a template with `{date}` where the document prints it.
         */
        url: readonly string[];
    };

    /** The document's own heading for an empty record, with the date it was established beside it. */
    emptyRecordMarkers: readonly string[];
}

/**
 * What an extract of FOD Justitie prints, per language it issues them in. A document is read with
 * the wording of one language only: its heading decides which, so a document mixing the labels of
 * two languages is not an extract we read.
 *
 * Wordings are spelled with the straight apostrophe: the lines of a document are brought to that
 * spelling before they are read, see `normalizeApostrophes`.
 */
export const JUDICIAL_RECORD_WORDINGS = {
    nl: {
        heading: 'Uittreksel uit het strafregister',
        labels: {
            lastName: ['Naam', 'Familienaam'],
            firstName: ['Voorna(a)m(en)', 'Voornaam', 'Voornamen'],
            birthDay: ['Geboortedatum'],
            documentDate: ['Datum'],
            purpose: ['Finaliteit van het uittreksel'],
            url: ['De authenticiteit van dit uittreksel kan tot {date} gecontroleerd worden via'],
        },
        emptyRecordMarkers: ['BLANCO STRAFREGISTER'],
    },
    fr: {
        heading: 'Extrait du Casier Judiciaire Central',
        labels: {
            lastName: ['Nom'],
            firstName: ['Prénom(s)', 'Prénom', 'Prénoms'],
            birthDay: ['Date de naissance'],
            documentDate: ['Date'],
            purpose: ['Finalité de l\'extrait'],
            url: ['L\'authenticité de cet extrait peut être contrôlée jusqu\'au {date} via'],
        },
        emptyRecordMarkers: ['CASIER JUDICIAIRE NÉANT'],
    },
} as const satisfies Record<string, JudicialRecordWording>;

export type JudicialRecordLanguage = keyof typeof JUDICIAL_RECORD_WORDINGS;

const JUDICIAL_RECORD_LANGUAGES = Object.keys(JUDICIAL_RECORD_WORDINGS) as JudicialRecordLanguage[];

/** The model for activities with minors, which is the only one we accept. */
export const JUDICIAL_RECORD_MODEL = '596.2';

export interface JudicialRecordExtract {
    /**
     * The language whose wording the document was read with, decided by its heading. Null when it
     * prints no heading we know, or the headings of more than one language: every other field is then
     * null too, rather than read with labels the document may not be using.
     */
    language: JudicialRecordLanguage | null;

    firstName: string | null;
    lastName: string | null;
    birthDay: Date | null;

    /** The day the extract was drawn up, as its header prints it. */
    documentDate: Date | null;

    /** Names the model, as `596.2 - model bestemd voor de contacten met minderjarigen` or `596.2 - modèle destiné aux contacts avec mineurs`. */
    purpose: string | null;

    /**
     * The date beside the empty record marker, null when the extract does not carry the marker -
     * which is the whole determination: a record that is not empty does not print it.
     */
    emptyRecordSince: Date | null;

    /** Both or neither: they are read from one sentence. */
    url: string | null;
    urlExpiry: Date | null;
}

/** Capitals and spacing are how a pdf happens to set a heading, not which heading it is. */
function normalizeHeading(value: string): string {
    return value.replace(/\s+/g, ' ').trim().toUpperCase();
}

/**
 * Which apostrophe a pdf carries in its text is not something the printed page shows, so every line
 * is read with the straight one.
 */
export function normalizeApostrophes(value: string): string {
    return value.replace(/[‘’ʼ]/g, '\'');
}

/**
 * The one language whose heading the document prints on a line of its own. A document printing the
 * headings of two languages answers neither: which labels it uses is then a guess.
 */
export function readJudicialRecordLanguage(lines: string[]): JudicialRecordLanguage | null {
    const printed = new Set(lines.map(normalizeHeading));
    const languages = JUDICIAL_RECORD_LANGUAGES.filter(language => printed.has(normalizeHeading(JUDICIAL_RECORD_WORDINGS[language].heading)));

    return languages.length === 1 ? languages[0] : null;
}

/**
 * The url is validated rather than trusted. It comes out of a document we did not author and ends up
 * in a link a member clicks, so a value that is not FOD Justitie's own form is dropped along with its
 * date rather than carried half-way.
 */
function readVerifiableUrl(lines: string[], labels: readonly string[]): { url: string; urlExpiry: Date } | null {
    const printed = readDatedLabelledValue(lines, labels);

    if (printed === null) {
        return null;
    }

    const url = readJudicialRecordExtractUrl(printed.value);

    return url === null ? null : { url, urlExpiry: printed.date };
}

/**
 * A field that does not resolve is null rather than an error, so the check that needs it fails with
 * its own reason - where one opaque "unreadable" for the whole document would say nothing useful.
 */
export function readJudicialRecordExtract(printedLines: string[]): JudicialRecordExtract {
    const lines = printedLines.map(normalizeApostrophes);
    const language = readJudicialRecordLanguage(lines);

    if (language === null) {
        return {
            language,
            firstName: null,
            lastName: null,
            birthDay: null,
            documentDate: null,
            purpose: null,
            emptyRecordSince: null,
            url: null,
            urlExpiry: null,
        };
    }

    const { labels, emptyRecordMarkers } = JUDICIAL_RECORD_WORDINGS[language];

    return {
        language,
        firstName: readLabelledValue(lines, labels.firstName),
        lastName: readLabelledValue(lines, labels.lastName),
        birthDay: parsePrintedDate(readLabelledValue(lines, labels.birthDay)),
        documentDate: parsePrintedDate(readInlineLabelledValue(lines, labels.documentDate)),
        purpose: readValueOnNextLine(lines, labels.purpose),
        emptyRecordSince: readMarkerDate(lines, emptyRecordMarkers),
        ...(readVerifiableUrl(lines, labels.url) ?? { url: null, urlExpiry: null }),
    };
}
