import { SimpleError } from '@stamhoofd/common-errors';
import { JudicialRecordCheck } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { checkJudicialRecord } from '../src/checkJudicialRecord.js';

const extractPdfText = vi.hoisted(() => vi.fn());
vi.mock('@stamhoofd/pdf-parse', () => ({ extractPdfText }));
vi.mock('@stamhoofd/signed-pdf', () => ({ verifyPdfFromFodJustitie: () => Promise.resolve({ signedAt: new Date(), certificatePath: [] }) }));

const request = { data: new Uint8Array(), firstName: 'Jan', lastName: 'Voorbeeld', birthDay: null, maxAgeInDays: 31 };

test.each(['invalid_pdf', 'pdf_too_large', 'pdf_without_text', 'pdf_too_many_pages'])('a reviewer is not asked to upload the original file after %s', async (code) => {
    extractPdfText.mockRejectedValue(new SimpleError({ code, message: 'Unreadable', human: 'Laad het originele pdf-bestand op.' }));

    const forMember = (await checkJudicialRecord(request)).report;
    expect(forMember.get(JudicialRecordCheck.Authentic)!.isPassed).toBe(true);
    expect(forMember.get(JudicialRecordCheck.Identity)!.reason).toContain('Laad het originele');

    const forReviewer = (await checkJudicialRecord({ ...request, review: { deliveredAt: new Date(), maxAgeInDays: 90 } })).report;
    expect(forReviewer.get(JudicialRecordCheck.Identity)!.isPassed).toBe(false);
    expect(forReviewer.get(JudicialRecordCheck.Identity)!.reason).toContain('Kijk zelf na');
    expect(forReviewer.get(JudicialRecordCheck.Identity)!.reason).not.toContain('Laad het originele');
});
