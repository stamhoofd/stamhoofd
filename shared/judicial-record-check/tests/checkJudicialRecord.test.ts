import { JudicialRecordCheck, JudicialRecordCheckStatus, judicialRecordChecksInOrder } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { JudicialRecordCheckRequest } from '../src/checkJudicialRecord.js';
import { checkJudicialRecord, checkJudicialRecordContent } from '../src/checkJudicialRecord.js';
import { readJudicialRecordExtract } from '../src/JudicialRecordExtract.js';
import type { JudicialRecordLayout } from '../src/JudicialRecordLayout.js';

/** A document printed as an extract of FOD Justitie: `JudicialRecordLayout.test.ts` holds that. */
const LAID_OUT_AS_AN_EXTRACT: JudicialRecordLayout = {
    hasUnexpectedPageCount: false,
    hasUnexpectedPositions: false,
    hasUnexpectedMarker: false,
};

/** The moment the signature of the fixture says it was made, so the day the extract was drawn up. */
const SIGNED_AT = new Date('2026-11-02T17:02:46.000Z');

/** Eight days after the document was drawn up. */
const NOW = new Date('2026-11-10T09:00:00.000Z');

const MEMBER: Omit<JudicialRecordCheckRequest, 'data'> = {
    firstName: 'Jan',
    lastName: 'Janssens',
    birthDay: new Date('2006-04-05T00:00:00.000Z'),
    maxAgeInDays: 31,
};

function lines(overrides: { date?: string; lastName?: string; firstName?: string; birthDay?: string; purpose?: string; emptyRecord?: string | null } = {}): string[] {
    const all = [
        `Ref. doc : 20261102-5351 - Datum : ${overrides.date ?? '02/11/2026'} Betreft : JANSSENS JAN - 05/04/2006 1 / 1`,
        'UITTREKSEL UIT HET STRAFREGISTER',
        `Naam : ${overrides.lastName ?? 'JANSSENS'}`,
        `Voornaam : ${overrides.firstName ?? 'JAN PIETER'}`,
        `Geboortedatum : ${overrides.birthDay ?? '05/04/2006'}`,
        'Finaliteit van het uittreksel :',
        overrides.purpose ?? '596.2 - model bestemd voor de contacten met minderjarigen',
    ];

    const emptyRecordSince = overrides.emptyRecord === undefined ? '02/11/2026' : overrides.emptyRecord;

    if (emptyRecordSince !== null) {
        all.push(`BLANCO STRAFREGISTER (${emptyRecordSince})`);
    }

    return all;
}

function check(overrides: Parameters<typeof lines>[0] = {}, member: Partial<Omit<JudicialRecordCheckRequest, 'data'>> = {}, layout: Partial<JudicialRecordLayout> = {}) {
    const results = checkJudicialRecordContent(readJudicialRecordExtract(lines(overrides)), { ...MEMBER, ...member }, SIGNED_AT, NOW, { ...LAID_OUT_AS_AN_EXTRACT, ...layout });

    return new Map(results.map(result => [result.check, result]));
}

describe('checkJudicialRecordContent', () => {
    test('passes every content check on an empty record extract of the member', () => {
        const results = check();

        for (const [name, result] of results) {
            expect(result.status, name).toBe(JudicialRecordCheckStatus.Passed);
            expect(result.reason, name).not.toBe('');
        }
    });

    test('passes every content check on an empty record extract of the member in French', () => {
        const extract = readJudicialRecordExtract([
            'Réf. doc : 20261102-5351 - Date : 02/11/2026 Concerne : JANSSENS JAN - 05/04/2006 1 / 1',
            'Extrait du Casier Judiciaire Central',
            'Nom : JANSSENS',
            'Prénom(s) : JAN PIETER',
            'Date de naissance : 05/04/2006',
            'Finalité de l\'extrait :',
            '596.2 - modèle destiné aux contacts avec mineurs',
            'CASIER JUDICIAIRE NÉANT (02/11/2026)',
        ]);

        for (const result of checkJudicialRecordContent(extract, MEMBER, SIGNED_AT, NOW, LAID_OUT_AS_AN_EXTRACT)) {
            expect(result.status, result.check).toBe(JudicialRecordCheckStatus.Passed);
        }
    });

    test('fails every content check with one reason on a document that is not a Dutch or French extract', () => {
        const extract = readJudicialRecordExtract(lines().filter(line => line !== 'UITTREKSEL UIT HET STRAFREGISTER'));
        const results = checkJudicialRecordContent(extract, MEMBER, SIGNED_AT, NOW, LAID_OUT_AS_AN_EXTRACT);

        expect(results.map(result => result.check)).toEqual([JudicialRecordCheck.Model, JudicialRecordCheck.Identity, JudicialRecordCheck.Age, JudicialRecordCheck.EmptyRecord]);
        expect(results.every(result => result.isFailed)).toBe(true);
        expect(new Set(results.map(result => result.reason)).size).toBe(1);
    });

    describe('model', () => {
        test('refuses another model', () => {
            expect(check({ purpose: '596.1 - model bestemd voor gereglementeerde activiteiten' }).get(JudicialRecordCheck.Model)!.isFailed).toBe(true);
        });

        test('refuses a model that only mentions 596.2', () => {
            expect(check({ purpose: '596.1 - niet te verwarren met model 596.2' }).get(JudicialRecordCheck.Model)!.isFailed).toBe(true);
        });

        test('refuses a document of more than one page', () => {
            const result = check({}, {}, { hasUnexpectedPageCount: true }).get(JudicialRecordCheck.Model)!;

            expect(result.isFailed).toBe(true);
            expect(result.reason).toContain('pagina');
        });

        test('refuses a document that prints the values of an extract somewhere else', () => {
            const result = check({}, {}, { hasUnexpectedPositions: true }).get(JudicialRecordCheck.Model)!;

            expect(result.isFailed).toBe(true);
            expect(result.reason).toContain('opmaak');
        });

        test('says what the document is before saying how it is laid out', () => {
            // A 596.1 extract is laid out as its own model, so its layout is wrong too: being told
            // the wrong kind of document was uploaded is the thing to fix
            const result = check({ purpose: '596.1 - model bestemd voor gereglementeerde activiteiten' }, {}, { hasUnexpectedPositions: true }).get(JudicialRecordCheck.Model)!;

            expect(result.reason).toContain('596.2');
            expect(result.reason).not.toContain('opmaak');
        });
    });

    describe('identity', () => {
        test('accepts a member who goes by one of their given names', () => {
            expect(check({ firstName: 'JAN PIETER MARIA' }).get(JudicialRecordCheck.Identity)!.isPassed).toBe(true);
        });

        test('accepts a name written with other accents and capitals', () => {
            expect(check({ lastName: 'DE LÉTTER', firstName: 'JÀN' }, { lastName: 'de Letter', firstName: 'Jan' }).get(JudicialRecordCheck.Identity)!.isPassed).toBe(true);
        });

        test('refuses the extract of someone else, naming both the member and the document', () => {
            const result = check({ lastName: 'PEETERS' }).get(JudicialRecordCheck.Identity)!;

            expect(result.isFailed).toBe(true);
            expect(result.reason).toContain('Jan Janssens');
            expect(result.reason).toContain('PEETERS');
        });

        test('refuses another birth date, naming both dates rather than the name', () => {
            const result = check({ birthDay: '05/04/2007' }).get(JudicialRecordCheck.Identity)!;

            expect(result.isFailed).toBe(true);
            expect(result.reason).toContain('2007');
            expect(result.reason).toContain('2006');
        });

        test('refuses a given name the document does not hold', () => {
            expect(check({ firstName: 'PIETER' }).get(JudicialRecordCheck.Identity)!.isFailed).toBe(true);
        });

        test('refuses a member without a birth date, which nothing on the document can match', () => {
            const result = check({}, { birthDay: null }).get(JudicialRecordCheck.Identity)!;

            expect(result.isFailed).toBe(true);
            expect(result.reason).toContain('onbekend');
        });

        test('fails when the name is not on the document at all', () => {
            const results = checkJudicialRecordContent(readJudicialRecordExtract(['UITTREKSEL UIT HET STRAFREGISTER']), MEMBER, SIGNED_AT, NOW, LAID_OUT_AS_AN_EXTRACT);

            expect(results.find(result => result.check === JudicialRecordCheck.Identity)!.isFailed).toBe(true);
        });
    });

    describe('age', () => {
        test('refuses a document older than the maximum age', () => {
            const result = check({}, { maxAgeInDays: 7 }).get(JudicialRecordCheck.Age)!;

            expect(result.isFailed).toBe(true);
            expect(result.reason).toContain('7');
        });

        test('accepts a document exactly as old as the maximum age', () => {
            expect(check({}, { maxAgeInDays: 8 }).get(JudicialRecordCheck.Age)!.isPassed).toBe(true);
        });

        test('refuses a printed date that is not the day the document was signed', () => {
            // The signature covers the bytes of the document, so a header holding another date is
            // not a modified document - it is a document that was drawn up on another day
            expect(check({ date: '01/11/2026' }).get(JudicialRecordCheck.Age)!.isFailed).toBe(true);
        });

        test('refuses a document drawn up after today', () => {
            // A document of tomorrow is not a fresh document: nothing says what it will hold then
            const signedAt = new Date('2026-11-20T17:02:46.000Z');
            const results = checkJudicialRecordContent(readJudicialRecordExtract(lines({ date: '20/11/2026', emptyRecord: '20/11/2026' })), MEMBER, signedAt, NOW, LAID_OUT_AS_AN_EXTRACT);
            const result = results.find(result => result.check === JudicialRecordCheck.Age)!;

            expect(result.isFailed).toBe(true);
            expect(result.reason).toContain('toekomst');
        });

        test('fails when the document carries no date', () => {
            expect(check({ date: 'onbekend' }).get(JudicialRecordCheck.Age)!.isFailed).toBe(true);
        });

        describe('for a reviewer', () => {
            /** Judged long after `NOW`, when the delivery has been waiting on a reviewer. */
            function review(daysAfterDocument: number, deliveredAt: Date) {
                const atDate = new Date(SIGNED_AT.getTime() + daysAfterDocument * 24 * 60 * 60 * 1000);
                const results = checkJudicialRecordContent(readJudicialRecordExtract(lines()), { ...MEMBER, review: { deliveredAt, maxAgeInDays: 90 } }, SIGNED_AT, atDate, LAID_OUT_AS_AN_EXTRACT);

                return results.find(result => result.check === JudicialRecordCheck.Age)!;
            }

            test('accepts a document delivered in time that is older than the delivery limit by now', () => {
                expect(review(60, NOW).isPassed).toBe(true);
            });

            test('refuses a document that was too old on the day it was delivered', () => {
                const deliveredAt = new Date('2026-12-10T09:00:00.000Z');
                const result = review(40, deliveredAt);

                expect(result.isFailed).toBe(true);
                expect(result.reason).toContain('31');
                expect(result.reason).toContain('geüpload');
            });

            test('refuses a document delivered in time once it is older than the review limit', () => {
                expect(review(90, NOW).isPassed).toBe(true);

                const result = review(91, NOW);

                expect(result.isFailed).toBe(true);
                expect(result.reason).toContain('90');
            });

            test('refuses a delivery dated before the document was drawn up', () => {
                const result = review(10, new Date('2026-10-20T09:00:00.000Z'));

                expect(result.isFailed).toBe(true);
                expect(result.reason).toContain('toekomst');
            });
        });
    });

    describe('empty record', () => {
        test('refuses an extract without the marker', () => {
            expect(check({ emptyRecord: null }).get(JudicialRecordCheck.EmptyRecord)!.isFailed).toBe(true);
        });

        test('refuses a marker dated before the day the extract was drawn up', () => {
            const result = check({ emptyRecord: '02/10/2026' }).get(JudicialRecordCheck.EmptyRecord)!;

            expect(result.isFailed).toBe(true);
            // Names the day the register was established to be empty, not the day of the document
            expect(result.reason).toContain(Formatter.date(new Date('2026-10-02T00:00:00.000Z'), true));
        });
    });
});

describe('checkJudicialRecord', () => {
    /**
     * The happy path cannot run here: it needs a pdf signed by FOD Justitie itself, and a real
     * extract holds someone's name, birth date and address. The content checks are covered above,
     * on the values of a document; this covers what the package does around them.
     */
    test('reports the signature failure and leaves the content checks without a verdict', async () => {
        const { report, certificatePath } = await checkJudicialRecord({
            ...MEMBER,
            data: new TextEncoder().encode('Dit is geen pdf.'),
        });

        expect(report.isPassed).toBe(false);
        expect(report.getChecks().map(result => result.check)).toEqual([...judicialRecordChecksInOrder]);

        // Nothing was established about a chain, so there is none to look certificates up in
        expect(certificatePath).toBeNull();

        const authentic = report.get(JudicialRecordCheck.Authentic)!;
        expect(authentic.isFailed).toBe(true);
        expect(authentic.reason).not.toBe('');

        for (const check of judicialRecordChecksInOrder.filter(check => check !== JudicialRecordCheck.Authentic)) {
            expect(report.get(check)!.status, check).toBe(JudicialRecordCheckStatus.Pending);
        }
    });

    describe('only asks the member to upload the original file, not a reviewer', () => {
        const review = { deliveredAt: NOW, maxAgeInDays: 90 };
        const instruction = /laad het originele|scan de QR-code/i;

        test.each([
            ['not a pdf', 'Dit is geen pdf.', 'geen pdf'],
            ['no signature', '%PDF-1.4', 'niet digitaal ondertekend'],
            ['two signatures', '%PDF-1.4 /ByteRange /ByteRange', 'meer dan één'],
            ['an unreadable signature', '%PDF-1.4 /ByteRange', 'onleesbaar'],
            ['a change after signing', '%PDF-1.4 /ByteRange [0 1 2 3]', 'gewijzigd'],
        ])('%s', async (_, content, reason) => {
            const data = new TextEncoder().encode(content);

            const forMember = (await checkJudicialRecord({ ...MEMBER, data })).report.get(JudicialRecordCheck.Authentic)!.reason;
            expect(forMember).toContain(reason);
            expect(forMember).toMatch(instruction);

            const forReviewer = (await checkJudicialRecord({ ...MEMBER, data, review })).report.get(JudicialRecordCheck.Authentic)!.reason;
            expect(forReviewer).toContain(reason);
            expect(forReviewer).not.toMatch(instruction);
        });

        test.each([{ hasUnexpectedPageCount: true }, { hasUnexpectedPositions: true }])('an unexpected layout %o', (layout) => {
            expect(check({}, {}, layout).get(JudicialRecordCheck.Model)!.reason).toMatch(instruction);

            const result = check({}, { review }, layout).get(JudicialRecordCheck.Model)!;
            expect(result.isFailed).toBe(true);
            expect(result.reason).not.toBe('');
            expect(result.reason).not.toMatch(instruction);
        });

        test('a document that is not recognised', () => {
            const reason = (request: Partial<JudicialRecordCheckRequest>) => checkJudicialRecordContent(readJudicialRecordExtract(['Factuur']), { ...MEMBER, ...request }, SIGNED_AT, NOW, LAID_OUT_AS_AN_EXTRACT)[0].reason;

            expect(reason({})).toMatch(instruction);
            expect(reason({ review })).toContain('herkennen dit document niet');
            expect(reason({ review })).not.toMatch(instruction);
        });
    });
});
