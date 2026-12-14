import type { PdfText, PdfTextLine } from '@stamhoofd/pdf-parse';
import { readJudicialRecordLanguage } from '../src/JudicialRecordExtract.js';
import { readJudicialRecordLayout } from '../src/JudicialRecordLayout.js';

/**
 * Where an issued extract prints the values these checks read, measured off real ones. A test that
 * moved a line by hand would only ever agree with itself, so every case below starts here.
 */
const EXTRACT_LINES: PdfTextLine[] = [
    { text: 'Ref. doc : 20261102-5351 - Datum : 02/11/2026 Betreft : JANSSENS JAN - 05/04/2006 1 / 1', page: 1, x: 38, y: 796, fontSize: 8 },
    { text: 'Centraal strafregister', page: 1, x: 37, y: 725, fontSize: 10 },
    { text: 'Uittreksel uit het strafregister', page: 1, x: 36, y: 603, fontSize: 16 },
    { text: 'Naam : JANSSENS', page: 1, x: 36, y: 573, fontSize: 10 },
    { text: 'Voorna(a)m(en) : JAN PIETER', page: 1, x: 36, y: 559, fontSize: 10 },
    { text: 'Geboortedatum : 05/04/2006', page: 1, x: 36, y: 545, fontSize: 10 },
    { text: 'Finaliteit van het uittreksel :', page: 1, x: 36, y: 473, fontSize: 10 },
    { text: '596.2 - model bestemd voor de contacten met minderjarigen', page: 1, x: 36, y: 460, fontSize: 9 },
    { text: 'BLANCO STRAFREGISTER (02/11/2026)', page: 1, x: 125.03, y: 352, fontSize: 20 },
    { text: 'De authenticiteit van dit uittreksel kan tot 01/02/2027 gecontroleerd worden via :', page: 1, x: 34, y: 157, fontSize: 8 },
    { text: 'https://just-crimeviewer-ctz.just.fgov.be/record/2331f637-9f30-46bd-9a3f-be62ff76d7dc-CJCS', page: 1, x: 34, y: 149, fontSize: 8 },
];

const MARKER = 'BLANCO STRAFREGISTER (02/11/2026)';

/**
 * The French extract, measured off an issued one: the same template, with only the centred marker
 * starting elsewhere because its words are longer.
 */
const FRENCH_EXTRACT_LINES: PdfTextLine[] = [
    { text: 'Réf. doc : 20261105-0006 - Date : 05/11/2026 Concerne : DUPONT JEAN - 05/04/2006 1 / 1', page: 1, x: 38, y: 796, fontSize: 8 },
    { text: 'Casier judiciaire central', page: 1, x: 37, y: 725, fontSize: 10 },
    { text: 'Extrait du Casier Judiciaire Central', page: 1, x: 36, y: 603.72, fontSize: 16 },
    { text: 'Nom : DUPONT', page: 1, x: 36, y: 573.68, fontSize: 10 },
    { text: 'Prénom(s) : JEAN PIERRE', page: 1, x: 36, y: 559, fontSize: 10 },
    { text: 'Date de naissance : 05/04/2006', page: 1, x: 36, y: 545, fontSize: 10 },
    { text: 'Finalité de l\'extrait :', page: 1, x: 36, y: 473, fontSize: 10 },
    { text: '596.2 - modèle destiné aux contacts avec mineurs', page: 1, x: 36, y: 460, fontSize: 9 },
    { text: 'CASIER JUDICIAIRE NÉANT (05/11/2026)', page: 1, x: 120.6, y: 352.42, fontSize: 20 },
    { text: 'L\'authenticité de cet extrait peut être contrôlée jusqu\'au 04/02/2027 via :', page: 1, x: 34, y: 157, fontSize: 8 },
    { text: 'https://just-crimeviewer-ctz.just.fgov.be/record/2331f637-9f30-46bd-9a3f-be62ff76d7dc-CJCS', page: 1, x: 34, y: 149, fontSize: 8 },
];

const FRENCH_MARKER = 'CASIER JUDICIAIRE NÉANT (05/11/2026)';

function layoutOf(lines: PdfTextLine[], pageCount = 1) {
    // The language as the extract is read in, so a case below changes it the way a document would
    return readJudicialRecordLayout({ pageCount, lines } satisfies PdfText, readJudicialRecordLanguage(lines.map(line => line.text)));
}

/** The same document with one line moved, resized, removed or repeated. */
function withLine(text: string, changes: Partial<PdfTextLine> | null, extra?: PdfTextLine, of = EXTRACT_LINES): PdfTextLine[] {
    const lines = of.flatMap((line) => {
        if (line.text !== text) {
            return [line];
        }

        return changes === null ? [] : [{ ...line, ...changes }];
    });

    return extra ? [...lines, extra] : lines;
}

describe('readJudicialRecordLayout', () => {
    test('accepts an extract as FOD Justitie prints it', () => {
        expect(layoutOf(EXTRACT_LINES)).toEqual({
            hasUnexpectedPageCount: false,
            hasUnexpectedPositions: false,
            hasUnexpectedMarker: false,
        });
    });

    describe('the page count', () => {
        test('refuses a document of more than one page', () => {
            expect(layoutOf(EXTRACT_LINES, 2).hasUnexpectedPageCount).toBe(true);
        });

        test('refuses a value printed on a second page', () => {
            expect(layoutOf(withLine(MARKER, { page: 2 }), 2).hasUnexpectedMarker).toBe(true);
        });
    });

    describe('the empty record marker', () => {
        test('refuses it printed somewhere else on the page', () => {
            expect(layoutOf(withLine(MARKER, { y: 300 })).hasUnexpectedMarker).toBe(true);
        });

        test('refuses it printed in the margin a field is printed in', () => {
            expect(layoutOf(withLine(MARKER, { x: 36 })).hasUnexpectedMarker).toBe(true);
        });

        test('refuses it printed in the size of the body text around it', () => {
            expect(layoutOf(withLine(MARKER, { fontSize: 10 })).hasUnexpectedMarker).toBe(true);
        });

        test('refuses it printed larger than the heading it is', () => {
            expect(layoutOf(withLine(MARKER, { fontSize: 28 })).hasUnexpectedMarker).toBe(true);
        });

        test('refuses a second one printed elsewhere, whichever of the two a check read', () => {
            expect(layoutOf(withLine(MARKER, {}, { text: MARKER, page: 1, x: 36, y: 250, fontSize: 10 })).hasUnexpectedMarker).toBe(true);
        });

        test('reports it apart from the rest of the document', () => {
            expect(layoutOf(withLine(MARKER, { y: 300 })).hasUnexpectedPositions).toBe(false);
        });

        test('accepts the baseline a printed line is nudged to', () => {
            expect(layoutOf(withLine(MARKER, { y: 353.5 })).hasUnexpectedMarker).toBe(false);
        });
    });

    describe('the values the other checks read', () => {
        test('refuses a name printed somewhere else', () => {
            expect(layoutOf(withLine('Naam : JANSSENS', { y: 400 })).hasUnexpectedPositions).toBe(true);
        });

        test('refuses a purpose printed in the size of a heading', () => {
            expect(layoutOf(withLine('596.2 - model bestemd voor de contacten met minderjarigen', { fontSize: 20 })).hasUnexpectedPositions).toBe(true);
        });

        test('refuses a document that does not print one of them at all', () => {
            expect(layoutOf(withLine('Geboortedatum : 05/04/2006', null)).hasUnexpectedPositions).toBe(true);
        });

        test('refuses a document whose header is not the header of an extract', () => {
            expect(layoutOf(withLine('Uittreksel uit het strafregister', { text: 'UITTREKSEL UIT HET STRAFREGISTER - kopie' })).hasUnexpectedPositions).toBe(true);
        });

        test('reports them apart from the marker', () => {
            expect(layoutOf(withLine('Naam : JANSSENS', { y: 400 })).hasUnexpectedMarker).toBe(false);
        });

        test('accepts text it has no expectation about, wherever the document prints it', () => {
            expect(layoutOf(withLine('Centraal strafregister', { x: 300, y: 700, fontSize: 13 })).hasUnexpectedPositions).toBe(false);
        });
    });

    describe('a French extract', () => {
        test('accepts it as FOD Justitie prints it', () => {
            expect(layoutOf(FRENCH_EXTRACT_LINES)).toEqual({
                hasUnexpectedPageCount: false,
                hasUnexpectedPositions: false,
                hasUnexpectedMarker: false,
            });
        });

        test('accepts it whatever apostrophe it is printed with', () => {
            const lines = FRENCH_EXTRACT_LINES.map(line => ({ ...line, text: line.text.replaceAll('\'', '’') }));

            expect(layoutOf(lines).hasUnexpectedPositions).toBe(false);
        });

        test('refuses its marker printed where the Dutch marker is', () => {
            expect(layoutOf(withLine(FRENCH_MARKER, { x: 125 }, undefined, FRENCH_EXTRACT_LINES)).hasUnexpectedMarker).toBe(true);
        });

        test('refuses a name printed somewhere else', () => {
            expect(layoutOf(withLine('Nom : DUPONT', { y: 400 }, undefined, FRENCH_EXTRACT_LINES)).hasUnexpectedPositions).toBe(true);
        });

        test('refuses a French heading over the fields of a Dutch extract', () => {
            const lines = withLine('Uittreksel uit het strafregister', { text: 'Extrait du Casier Judiciaire Central' });

            expect(layoutOf(lines).hasUnexpectedPositions).toBe(true);
        });

        test('refuses a document whose language could not be decided', () => {
            const layout = readJudicialRecordLayout({ pageCount: 1, lines: FRENCH_EXTRACT_LINES }, null);

            expect(layout.hasUnexpectedPositions).toBe(true);
            expect(layout.hasUnexpectedMarker).toBe(true);
        });

        test('refuses the Dutch marker on a French extract', () => {
            const lines = withLine(FRENCH_MARKER, { text: MARKER, x: 125.03 }, undefined, FRENCH_EXTRACT_LINES);

            expect(layoutOf(lines).hasUnexpectedMarker).toBe(true);
        });
    });
});
