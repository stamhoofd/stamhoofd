import { logs, SeverityNumber } from '@opentelemetry/api';
import { Address } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import {
    RegisteredCompany,
    RegisteredDirector,
} from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import { Country } from '@stamhoofd/types/Country';
import { XMLParser } from 'fast-xml-parser';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const logger = logs.getLogger('@stamhoofd/api');

const MaxRequestMs = 5_000;
const Url = 'https://kbopub.economie.fgov.be/kbopubws180000/services/wsKBOPub';
const Wss = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss';

/** 10001 and 10003 mean the same as 00001 and 00003, but are not deducted from the balance. */
const SuccessCodes = new Set(['00001', '10001']);
/** The qualification 'Onderworpen aan btw', which companies with a VAT number have. */
const VATNumberCode = '00084';
/** No data, invalid number, number not assigned, number cancelled, company not active yet. */
const NotFoundCodes = new Set(['00003', '10003', '00005', '00010', '00014', '00016']);

/**
 * Official codes:
 * https://economie.fgov.be/en/themes/enterprises/crossroads-bank-enterprises/services-administrations/tables-codes
 */
const LegalFormCodes: [CompanyLegalForm, string[]][] = [
    [CompanyLegalForm.Association, ['017', '117', '125', '325']],
    [CompanyLegalForm.Foundation, ['026', '029']],
    [CompanyLegalForm.PrivateLimitedCompany, ['010', '015', '215', '510', '515', '610', '616']],
    [CompanyLegalForm.PublicLimitedCompany, ['014', '114', '214', '514', '614']],
    [
        CompanyLegalForm.Cooperative,
        [
            '006',
            '008',
            '016',
            '106',
            '108',
            '116',
            '206',
            '208',
            '506',
            '508',
            '606',
            '608',
            '706',
            '716',
        ],
    ],
    [CompanyLegalForm.GeneralPartnership, ['011', '211', '511']],
    [CompanyLegalForm.LimitedPartnership, ['012', '212', '512', '612', '617']],
    [CompanyLegalForm.CivilPartnership, ['702']],
    [
        CompanyLegalForm.PublicBody,
        [
            '110',
            '124',
            // Eredienst, such as a kerkfabriek
            '128',
            '129',
            // Federal and regional governments
            '301',
            '302',
            '303',
            '310',
            '320',
            '330',
            '340',
            '350',
            // Provinces, municipalities, OCMW's and their organizations
            '400',
            '401',
            '411',
            '412',
            '413',
            '414',
            '415',
            '416',
            '417',
            '418',
            '419',
            '420',
            '421',
            '422',
        ],
    ],
];

const ChairpersonCode = '10010';
/** Director, manager of a company, managing director, chairperson, member of the management board. */
const DirectorCodes = new Set(['10002', '10006', '10007', ChairpersonCode, '10017']);

/** We save these as a normal association, so their abbreviation has to be in the name. */
const InternationalAssociationCodes = new Set(['125', '325']);

type Description = { Value?: string; Language?: string };
type Described = { Code?: string; Description?: Description[] };
type Enterprise = {
    JuridicalSituation?: { Status?: Described }[];
    TypeOfEnterprise?: string;
    JuridicalForm?: Described;
    Denomination?: Described[];
    Address?: {
        Street?: Described;
        HouseNumber?: string;
        Box?: string;
        Zipcode?: string;
        Municipality?: Described;
        Country?: Described;
        TypeOfAddress?: Described;
        StrikingOff?: string;
    }[];
    Qualification?: { Code?: string; Period?: { End?: string } }[];
    Function?: {
        Code?: string;
        Period?: { End?: string };
        Person?: { Surname?: string; GivenName?: string };
        StrikingOff?: string;
        ActiveFlag?: string;
    }[];
};
type Reply = {
    Envelope?: {
        Header?: {
            ReplyContext?: {
                ReplyStatus?: { Code?: string };
                AccountBalance?: string;
                SnapshotDate?: string;
            };
        };
        Body?: { ReadEnterpriseReply?: { Enterprise?: Enterprise } };
    };
};

const Lists = new Set([
    'Description',
    'Denomination',
    'Address',
    'JuridicalSituation',
    'Qualification',
    'Function',
]);
const parser = new XMLParser({
    removeNSPrefix: true,
    // Codes and numbers start with zeros
    parseTagValue: false,
    // Also decode numeric entities, such as &#233;
    htmlEntities: true,
    isArray: (name) => Lists.has(name),
});

function escapeXml(value: string) {
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function getText(described: Described | undefined): string {
    const descriptions = described?.Description ?? [];
    return (descriptions.find((d) => d.Language === 'nl') ?? descriptions[0])?.Value ?? '';
}

/**
 * Client for the KBO Public Search webservice of the FPS Economy.
 *
 * Every request is paid, so check the number before calling it.
 */
export class KboApi {
    static get isConfigured() {
        return !!STAMHOOFD.KBO_USERNAME && !!STAMHOOFD.KBO_PASSWORD;
    }

    /**
     * Returns null when the company does not exist.
     *
     * @param companyNumber ten digits
     */
    static async getCompany(companyNumber: string): Promise<RegisteredCompany | null> {
        const { KBO_USERNAME: username, KBO_PASSWORD: password } = STAMHOOFD;
        if (!username || !password) {
            throw new Error('KBO is not configured');
        }

        const response = await fetch(Url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '""' },
            body: this.createRequest(companyNumber, username, password),
            signal: AbortSignal.timeout(MaxRequestMs),
        });
        if (!response.ok) {
            throw new Error(`KBO request failed with status ${response.status}`);
        }

        const { Header, Body } = (parser.parse(await response.text()) as Reply).Envelope ?? {};
        const context = Header?.ReplyContext;
        const code = context?.ReplyStatus?.Code;
        logger.emit({
            body: 'KBO request completed',
            severityNumber: SeverityNumber.INFO,
            attributes: { code, balance: context?.AccountBalance },
        });

        if (code && NotFoundCodes.has(code)) {
            return null;
        }
        const enterprise = Body?.ReadEnterpriseReply?.Enterprise;
        if (!code || !SuccessCodes.has(code) || !enterprise) {
            throw new Error(`KBO request failed with code ${code ?? 'unknown'}`);
        }

        return RegisteredCompany.create({
            companyNumber,
            name: this.getName(enterprise),
            legalForm: this.getLegalForm(enterprise),
            address: this.getAddress(enterprise),
            isActive: !!enterprise.JuridicalSituation?.some((s) => s.Status?.Code === 'AC'),
            hasVATNumber: !!enterprise.Qualification?.some(
                (q) => q.Code === VATNumberCode && !q.Period?.End,
            ),
            directors: this.getDirectors(enterprise),
            updatedAt: context?.SnapshotDate ? new Date(context.SnapshotDate) : null,
        });
    }

    private static getName(enterprise: Enterprise): string | null {
        const names = (enterprise.Denomination ?? []).filter((d) => d.Code === '001');
        // Every language has its own denomination
        const dutch = names.find((d) => d.Description?.some((text) => text.Language === 'nl'));
        const name = getText(dutch ?? names[0]);
        const isInternational = InternationalAssociationCodes.has(
            enterprise.JuridicalForm?.Code ?? '',
        );
        return isInternational && name ? `${name} IVZW` : name || null;
    }

    private static getLegalForm(enterprise: Enterprise): CompanyLegalForm | null {
        if (enterprise.TypeOfEnterprise === 'EPP') {
            return CompanyLegalForm.SoleProprietorship;
        }
        const code = enterprise.JuridicalForm?.Code;
        return LegalFormCodes.find(([, codes]) => !!code && codes.includes(code))?.[0] ?? null;
    }

    private static getAddress(enterprise: Enterprise): Address | null {
        const address = enterprise.Address?.find(
            (a) => a.TypeOfAddress?.Code === 'REGO' && !a.StrikingOff && !a.Country,
        );
        if (!address) {
            return null;
        }
        // Our address fields always need a number
        const number = address.HouseNumber || 'z/n';
        return Address.create({
            street: getText(address.Street),
            number: address.Box ? `${number} bus ${address.Box}` : number,
            postalCode: address.Zipcode ?? '',
            city: getText(address.Municipality),
            country: Country.Belgium,
        });
    }

    /**
     * Somebody can have more than one function, for example director and chairperson. We only know their name, so two
     * directors with the same name become one.
     */
    private static getDirectors(enterprise: Enterprise): RegisteredDirector[] {
        const directors = new Map<string, RegisteredDirector>();
        for (const { Code, Period, Person, StrikingOff, ActiveFlag } of enterprise.Function ?? []) {
            const isActive = !Period?.End && !StrikingOff && ActiveFlag !== 'false';
            if (!Code || !DirectorCodes.has(Code) || !Person || !isActive) {
                continue;
            }
            const firstName = Person.GivenName ?? '';
            const lastName = Person.Surname ?? '';
            const key = `${firstName} ${lastName}`.toLowerCase();
            const director =
                directors.get(key) ?? RegisteredDirector.create({ firstName, lastName });
            director.isChairperson ||= Code === ChairpersonCode;
            directors.set(key, director);
        }
        return [...directors.values()];
    }

    private static createRequest(companyNumber: string, username: string, password: string) {
        const nonce = randomBytes(16);
        const created = new Date();
        const expires = new Date(created.getTime() + 5 * 60_000);
        const digest = createHash('sha1')
            .update(Buffer.concat([nonce, Buffer.from(created.toISOString() + password)]))
            .digest('base64');

        return `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:mes="http://economie.fgov.be/kbopub/webservices/v1/messages" xmlns:dat="http://economie.fgov.be/kbopub/webservices/v1/datamodel">
<soapenv:Header>
<wsse:Security xmlns:wsse="${Wss}-wssecurity-secext-1.0.xsd" xmlns:wsu="${Wss}-wssecurity-utility-1.0.xsd" soapenv:mustUnderstand="1">
<wsu:Timestamp><wsu:Created>${created.toISOString()}</wsu:Created><wsu:Expires>${expires.toISOString()}</wsu:Expires></wsu:Timestamp>
<wsse:UsernameToken>
<wsse:Username>${escapeXml(username)}</wsse:Username>
<wsse:Password Type="${Wss}-username-token-profile-1.0#PasswordDigest">${digest}</wsse:Password>
<wsse:Nonce EncodingType="${Wss}-soap-message-security-1.0#Base64Binary">${nonce.toString('base64')}</wsse:Nonce>
<wsu:Created>${created.toISOString()}</wsu:Created>
</wsse:UsernameToken>
</wsse:Security>
<mes:RequestContext><mes:Id>${randomUUID()}</mes:Id><mes:Language>nl</mes:Language></mes:RequestContext>
</soapenv:Header>
<soapenv:Body><mes:ReadEnterpriseRequest><dat:EnterpriseNumber>${companyNumber}</dat:EnterpriseNumber></mes:ReadEnterpriseRequest></soapenv:Body>
</soapenv:Envelope>`;
    }
}
