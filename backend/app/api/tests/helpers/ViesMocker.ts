import nock from 'nock';

import { resetNock } from './resetNock.js';

/**
 * Answers like the European register of VAT numbers (VIES).
 */
export class ViesMocker {
    /** Without the country, like VIES expects them. */
    validNumbers = new Set<string>();

    start() {
        nock('https://ec.europa.eu')
            .persist()
            .post('/taxation_customs/vies/rest-api/check-vat-number')
            .reply((_uri, body) => {
                const { vatNumber } = body as { vatNumber: string };
                return [200, { valid: this.validNumbers.has(vatNumber) }];
            });
    }

    stop() {
        resetNock();
    }
}
