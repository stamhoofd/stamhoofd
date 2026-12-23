import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';

export class BelcotaxConnectRequest extends AutoEncoder {
    /**
     * A company of the organization. Only for a connection of an organization.
     */
    @field({ decoder: StringDecoder, nullable: true })
    companyId: string | null = null;

    /**
     * The platform has no list of companies, so a connection of the platform names the KBO
     * number itself
     */
    @field({ decoder: StringDecoder, nullable: true })
    companyNumber: string | null = null;

    /**
     * Page of the dashboard to return to after logging in at FOD Financiën
     */
    @field({ decoder: StringDecoder })
    redirectUri = '';

    /**
     * Returned unchanged with the result, so the dashboard can check it started this flow
     */
    @field({ decoder: StringDecoder })
    spaState = '';
}

export class BelcotaxConnectResponse extends AutoEncoder {
    @field({ decoder: StringDecoder })
    authorizeUrl = '';
}
