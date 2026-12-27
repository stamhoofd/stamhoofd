import { TestUtils } from '@stamhoofd/test-utils';
import nock from 'nock';

import { resetNock } from './resetNock.js';

type KboCompany = {
    legalFormCode?: string;
    names: Record<string, string>;
    abbreviation?: string;
    address?: string;
    status?: 'AC' | 'ST';
    isNaturalPerson?: boolean;
    hasVATNumber?: boolean;
    functions?: KboFunction[];
};

type KboFunction = {
    code: string;
    /** First name and last name. Without a person, the function belongs to another company. */
    person?: [string, string];
    end?: string;
    strikingOff?: string;
    activeFlag?: boolean;
};

function describe(value: string, language = 'nl') {
    return `<ns2:Description><ns2:Value>${value}</ns2:Value><ns2:Language>${language}</ns2:Language></ns2:Description>`;
}

function createFunction({ code, person, end, strikingOff, activeFlag }: KboFunction) {
    return `<ns2:Function><ns2:Code>${code}</ns2:Code>${describe('Functie')}<ns2:Period><ns2:Begin>2020-01-01</ns2:Begin>${end ? `<ns2:End>${end}</ns2:End>` : ''}</ns2:Period>${person ? `<ns2:Person><ns2:Surname>${person[1]}</ns2:Surname><ns2:GivenName>${person[0]}</ns2:GivenName></ns2:Person>` : '<ns2:EnterpriseNumber>447757344</ns2:EnterpriseNumber>'}${strikingOff ? `<ns2:StrikingOff>${strikingOff}</ns2:StrikingOff>` : ''}${activeFlag === undefined ? '' : `<ns2:ActiveFlag>${activeFlag}</ns2:ActiveFlag>`}</ns2:Function>`;
}

/**
 * Answers like the KBO Public Search webservice.
 */
export class KboMocker {
    static readonly address = `<ns2:Address><ns2:Street><ns2:Code>0086</ns2:Code>${describe('Demostraat')}</ns2:Street><ns2:HouseNumber>12</ns2:HouseNumber><ns2:Box>3</ns2:Box><ns2:Zipcode>9000</ns2:Zipcode><ns2:Municipality><ns2:Code>44021</ns2:Code>${describe('Gent')}</ns2:Municipality><ns2:Begin>2005-02-01</ns2:Begin><ns2:TypeOfAddress><ns2:Code>REGO</ns2:Code>${describe('Adres van de maatschappelijke zetel')}</ns2:TypeOfAddress></ns2:Address>`;

    companies = new Map<string, KboCompany>();
    requests: string[] = [];
    isUnavailable = false;

    /** Without the mocker, the register is not configured: a test should never reach the real one. */
    start() {
        TestUtils.setEnvironment('KBO_USERNAME', 'test-user');
        TestUtils.setEnvironment('KBO_PASSWORD', 'test-password');
        nock('https://kbopub.economie.fgov.be')
            .persist()
            .post('/kbopubws180000/services/wsKBOPub')
            .reply((_uri, body) => {
                const request = body as string;
                this.requests.push(request);
                if (this.isUnavailable) {
                    return [500, 'Internal server error'];
                }
                const number = /<dat:EnterpriseNumber>(\d+)</.exec(request)?.[1] ?? '';
                const company = this.companies.get(number);
                return [200, this.createReply(number, company)];
            });
    }

    stop() {
        TestUtils.setEnvironment('KBO_USERNAME', undefined);
        TestUtils.setEnvironment('KBO_PASSWORD', undefined);
        resetNock();
    }

    reset() {
        this.companies.clear();
        this.requests = [];
        this.isUnavailable = false;
    }

    private createReply(number: string, company?: KboCompany) {
        const enterprise =
            company &&
            `<ns2:Enterprise><ns2:Number>${number}</ns2:Number><ns2:JuridicalSituation><ns2:Code>000</ns2:Code>${describe('Normale toestand')}<ns2:Status><ns2:Code>${company.status ?? 'AC'}</ns2:Code>${describe('Actief')}</ns2:Status></ns2:JuridicalSituation><ns2:TypeOfEnterprise>${company.isNaturalPerson ? 'EPP' : 'ELP'}</ns2:TypeOfEnterprise>${
                company.legalFormCode
                    ? `<ns2:JuridicalForm><ns2:Code>${company.legalFormCode}</ns2:Code>${describe('Rechtsvorm')}</ns2:JuridicalForm>`
                    : ''
            }${company.abbreviation ? `<ns2:Denomination><ns2:Code>002</ns2:Code>${describe(company.abbreviation)}</ns2:Denomination>` : ''}${Object.entries(
                company.names,
            )
                .map(
                    ([language, name]) =>
                        `<ns2:Denomination><ns2:Code>001</ns2:Code>${describe(name, language)}</ns2:Denomination>`,
                )
                .join(
                    '',
                )}${company.address ?? KboMocker.address}${company.hasVATNumber ? `<ns2:Qualification><ns2:Code>00084</ns2:Code>${describe('Onderworpen aan btw')}<ns2:Period><ns2:Begin>1993-06-01</ns2:Begin></ns2:Period></ns2:Qualification>` : ''}${(company.functions ?? []).map(createFunction).join('')}</ns2:Enterprise>`;
        return `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Header><ReplyContext xmlns:ns2="http://economie.fgov.be/kbopub/webservices/v1/datamodel" xmlns="http://economie.fgov.be/kbopub/webservices/v1/messages"><ReplyStatus><Code>${company ? '00001' : '00010'}</Code></ReplyStatus><AccountBalance>2999</AccountBalance><SnapshotDate>2026-12-22</SnapshotDate></ReplyContext></soap:Header><soap:Body>${enterprise ? `<ReadEnterpriseReply xmlns:ns2="http://economie.fgov.be/kbopub/webservices/v1/datamodel" xmlns="http://economie.fgov.be/kbopub/webservices/v1/messages">${enterprise}</ReadEnterpriseReply>` : ''}</soap:Body></soap:Envelope>`;
    }
}
