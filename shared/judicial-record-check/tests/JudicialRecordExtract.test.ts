import { readJudicialRecordExtract } from '../src/JudicialRecordExtract.js';

/**
 * The layout of a real extract: the date sits in the header next to the reference and the subject
 * rather than on a line of its own, the purpose is printed below its label, and the empty record
 * marker carries its own date.
 */
const EXTRACT_URL = 'https://just-crimeviewer-ctz.just.fgov.be/record/2331f637-9f30-46bd-9a3f-be62ff76d7dc-CJCS';

const EXTRACT_LINES = [
    'Ref. doc : 20261102-5351 - Datum : 02/11/2026 Betreft : JANSSENS JAN - 05/04/2006 1 / 1',
    'UITTREKSEL UIT HET STRAFREGISTER',
    'Naam : JANSSENS',
    'Voornaam : JAN PIETER',
    'Geboortedatum : 05/04/2006',
    'Finaliteit van het uittreksel :',
    '596.2 - model bestemd voor de contacten met minderjarigen',
    'BLANCO STRAFREGISTER (02/11/2026)',
    'De authenticiteit van dit uittreksel kan tot 01/02/2027 gecontroleerd worden via :',
    EXTRACT_URL,
];

/** The same extract drawn up in French, worded as FOD Justitie prints it. */
const FRENCH_EXTRACT_LINES = [
    'Réf. doc : 20261105-0006 - Date : 05/11/2026 Concerne : DUPONT JEAN - 05/04/2006 1 / 1',
    'Extrait du Casier Judiciaire Central',
    'Nom : DUPONT',
    'Prénom(s) : JEAN PIERRE',
    'Date de naissance : 05/04/2006',
    'Lieu de naissance : Namur (Belgique)',
    'Finalité de l\'extrait :',
    '596.2 - modèle destiné aux contacts avec mineurs',
    'CASIER JUDICIAIRE NÉANT (05/11/2026)',
    'L\'authenticité de cet extrait peut être contrôlée jusqu\'au 04/02/2027 via :',
    EXTRACT_URL,
];

describe('readJudicialRecordExtract', () => {
    test('reads every field of an extract', () => {
        expect(readJudicialRecordExtract(EXTRACT_LINES)).toEqual({
            language: 'nl',
            firstName: 'JAN PIETER',
            lastName: 'JANSSENS',
            birthDay: new Date('2006-04-05T00:00:00.000Z'),
            documentDate: new Date('2026-11-02T00:00:00.000Z'),
            purpose: '596.2 - model bestemd voor de contacten met minderjarigen',
            emptyRecordSince: new Date('2026-11-02T00:00:00.000Z'),
            url: EXTRACT_URL,
            urlExpiry: new Date('2027-02-01T00:00:00.000Z'),
        });
    });

    test('reads every field of a French extract', () => {
        expect(readJudicialRecordExtract(FRENCH_EXTRACT_LINES)).toEqual({
            language: 'fr',
            firstName: 'JEAN PIERRE',
            lastName: 'DUPONT',
            birthDay: new Date('2006-04-05T00:00:00.000Z'),
            documentDate: new Date('2026-11-05T00:00:00.000Z'),
            purpose: '596.2 - modèle destiné aux contacts avec mineurs',
            emptyRecordSince: new Date('2026-11-05T00:00:00.000Z'),
            url: EXTRACT_URL,
            urlExpiry: new Date('2027-02-04T00:00:00.000Z'),
        });
    });

    test('reads a French extract whatever apostrophe it is printed with', () => {
        const extract = readJudicialRecordExtract(FRENCH_EXTRACT_LINES.map(line => line.replaceAll('\'', '’')));

        expect(extract.purpose).toBe('596.2 - modèle destiné aux contacts avec mineurs');
        expect(extract.url).toBe(EXTRACT_URL);
    });

    test('reads a French extract mixing both apostrophes', () => {
        const extract = readJudicialRecordExtract(FRENCH_EXTRACT_LINES.map(line => line.replace('\'', '’')));

        expect(extract.purpose).toBe('596.2 - modèle destiné aux contacts avec mineurs');
        expect(extract.url).toBe(EXTRACT_URL);
    });

    test('does not read the birth date of a French extract as the date of the document', () => {
        const lines = FRENCH_EXTRACT_LINES.filter(line => !line.startsWith('Réf. doc'));

        expect(readJudicialRecordExtract(lines).documentDate).toBeNull();
    });

    test('reads a French extract only with French labels', () => {
        const lines = FRENCH_EXTRACT_LINES.map(line => line === 'Nom : DUPONT' ? 'Naam : DUPONT' : line);
        const extract = readJudicialRecordExtract(lines);

        expect(extract.language).toBe('fr');
        expect(extract.lastName).toBeNull();
    });

    test('reads a Dutch extract only with Dutch labels', () => {
        const lines = EXTRACT_LINES.map(line => line.startsWith('BLANCO') ? 'CASIER JUDICIAIRE NÉANT (02/11/2026)' : line);
        const extract = readJudicialRecordExtract(lines);

        expect(extract.language).toBe('nl');
        expect(extract.emptyRecordSince).toBeNull();
    });

    test('reads nothing from a document printing the headings of two languages', () => {
        const extract = readJudicialRecordExtract([...EXTRACT_LINES, 'Extrait du Casier Judiciaire Central']);

        expect(extract.language).toBeNull();
        expect(extract.lastName).toBeNull();
        expect(extract.emptyRecordSince).toBeNull();
    });

    test('reads nothing from a document without a heading of an extract', () => {
        const extract = readJudicialRecordExtract(EXTRACT_LINES.filter(line => line !== 'UITTREKSEL UIT HET STRAFREGISTER'));

        expect(extract.language).toBeNull();
        expect(extract.lastName).toBeNull();
    });

    test('does not take the heading mentioned inside a sentence as the heading', () => {
        const lines = EXTRACT_LINES.map(line => line === 'UITTREKSEL UIT HET STRAFREGISTER' ? 'Kopie van een uittreksel uit het strafregister' : line);

        expect(readJudicialRecordExtract(lines).language).toBeNull();
    });

    test('reads the date of the document rather than the other dates around it', () => {
        // The header holds a birth date too, and the empty record marker a third date
        expect(readJudicialRecordExtract(EXTRACT_LINES).documentDate).toEqual(new Date('2026-11-02T00:00:00.000Z'));
    });

    test('does not read the birth date as the date of the document', () => {
        const lines = EXTRACT_LINES.filter(line => !line.startsWith('Ref. doc'));

        expect(readJudicialRecordExtract(lines).documentDate).toBeNull();
    });

    test('leaves out a marker that is only mentioned', () => {
        const lines = EXTRACT_LINES.map(line => line.startsWith('BLANCO') ? 'Dit is geen BLANCO STRAFREGISTER (02/11/2026)' : line);

        expect(readJudicialRecordExtract(lines).emptyRecordSince).toBeNull();
    });

    test('leaves a field that does not resolve null', () => {
        const extract = readJudicialRecordExtract(['UITTREKSEL UIT HET STRAFREGISTER']);

        expect(extract).toEqual({
            language: 'nl',
            firstName: null,
            lastName: null,
            birthDay: null,
            documentDate: null,
            purpose: null,
            emptyRecordSince: null,
            url: null,
            urlExpiry: null,
        });
    });

    test('reads the url the extract prints and the day it stops being served', () => {
        const extract = readJudicialRecordExtract(EXTRACT_LINES);

        expect(extract.url).toBe(EXTRACT_URL);
        expect(extract.urlExpiry).toEqual(new Date('2027-02-01T00:00:00.000Z'));
    });

    test('drops the date along with a url that is not one FOD Justitie prints', () => {
        // A link a member would click, so a host we do not recognise is worth nothing with a date
        // beside it. Half an answer here would be a link somewhere we never meant to send them.
        const lines = EXTRACT_LINES.map(line => line === EXTRACT_URL ? 'https://just-crimeviewer-ctz.just.fgov.be.evil.example/record/2331f637-9f30-46bd-9a3f-be62ff76d7dc-CJCS' : line);
        const extract = readJudicialRecordExtract(lines);

        expect(extract.url).toBeNull();
        expect(extract.urlExpiry).toBeNull();
    });

    test('drops a url whose uuid is not the lowercase form', () => {
        const lines = EXTRACT_LINES.map(line => line === EXTRACT_URL ? EXTRACT_URL.toUpperCase() : line);

        expect(readJudicialRecordExtract(lines).url).toBeNull();
    });

    test('leaves the url null when the extract does not print the sentence', () => {
        const lines = EXTRACT_LINES.filter(line => !line.startsWith('De authenticiteit') && line !== EXTRACT_URL);
        const extract = readJudicialRecordExtract(lines);

        expect(extract.url).toBeNull();
        expect(extract.urlExpiry).toBeNull();
        // The rest of the document still reads
        expect(extract.lastName).toBe('JANSSENS');
    });
});
