import {
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    field,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { v4 as uuidv4 } from 'uuid';

import type { Company } from '../Company.js';

export const BelcotaxFeatureFlag = 'belcotax-api';

/**
 * The 10-digit KBO number FOD Financiën identifies a company by, or null when the company has
 * none. Only the format is checked: Belcotax validates the number itself.
 */
export function getBelcotaxCompanyNumber(company: Pick<Company, 'companyNumber'>): string | null {
    let value = (company.companyNumber ?? '').replace(/\D+/g, '');
    if (value.length === 9) {
        value = '0' + value;
    }
    return /^[019]\d{9}$/.test(value) ? value : null;
}

/**
 * Consent of a company (KBO number) for submitting to the Belcotax API of FOD Financiën on its
 * behalf. The tokens never leave the server.
 */
export class BelcotaxConnection extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    /**
     * Null for a connection of the platform, which submits for associations without a KBO number
     */
    @field({ decoder: StringDecoder, nullable: true })
    organizationId: string | null = null;

    /**
     * 10 digits, without separators
     */
    @field({ decoder: StringDecoder })
    companyNumber = '';

    /**
     * The legal representative who logged in at FOD Financiën
     */
    @field({ decoder: StringDecoder })
    representativeName = '';

    /**
     * When the legal representative last logged in at FOD Financiën
     */
    @field({ decoder: DateDecoder })
    connectedAt = new Date();

    /**
     * Every use of the connection extends it, because FOD's refresh tokens are single use and
     * valid for 7 days
     */
    @field({ decoder: DateDecoder })
    validUntil = new Date();

    /**
     * A legal representative has to log in again: the connection expired or FOD refused it
     */
    @field({ decoder: BooleanDecoder })
    hasAuthProblem = false;

    @field({ decoder: DateDecoder })
    createdAt = new Date();
}
