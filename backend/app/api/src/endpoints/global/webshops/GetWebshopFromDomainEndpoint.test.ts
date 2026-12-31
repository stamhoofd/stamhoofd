import { Request } from '@stamhoofd/node-endpoints';
import { OrganizationFactory, WebshopFactory } from '@stamhoofd/models';
import {
    SeatingMasterplan,
    SeatingMasterplanElement,
    SeatingPlan,
    TranslatedString,
    Version,
    WebshopMetaData,
    WebshopPrivateMetaData,
} from '@stamhoofd/structures';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { GetWebshopFromDomainEndpoint } from './GetWebshopFromDomainEndpoint.js';

describe('Endpoint.GetWebshopFromDomain', () => {
    const endpoint = new GetWebshopFromDomainEndpoint();

    test('Webshop previews of a custom domain do not include private data', async () => {
        const organization = await new OrganizationFactory({}).create();
        const domain = 'shop-' + organization.id + '.example.com';

        for (const domainUri of ['first', 'second']) {
            const webshop = await new WebshopFactory({
                organizationId: organization.id,
                privateMeta: WebshopPrivateMetaData.create({
                    authorId: 'secret-author-id',
                    notificationEmails: ['secret@example.com'],
                    defaultEmailId: 'secret-email-id',
                }),
            }).create();
            webshop.domain = domain;
            webshop.domainUri = domainUri;
            await webshop.save();
        }

        const r = Request.buildJson(
            'GET',
            `/v${Version}/webshop-from-domain?domain=${encodeURIComponent(domain)}`,
        );
        const response = await testServer.test(endpoint, r);

        expect(response.body.webshop).toBeNull();
        expect(response.body.webshops).toHaveLength(2);

        const encoded = JSON.stringify(response.body.encode({ version: Version }));
        expect(encoded).not.toContain('secret');
    });

    test('Pictures to trace a hall are not sent to visitors', async () => {
        const organization = await new OrganizationFactory({}).create();
        const elements = [
            SeatingMasterplanElement.create({ label: TranslatedString.create('Podium') }),
            SeatingMasterplanElement.create({
                label: TranslatedString.create('Floor plan'),
                onlyInEditor: true,
            }),
        ];
        const createWebshop = async (domain: string, domainUri: string | null) => {
            const webshop = await new WebshopFactory({
                organizationId: organization.id,
                meta: WebshopMetaData.create({
                    seatingPlans: [
                        SeatingPlan.create({ masterplan: SeatingMasterplan.create({ elements }) }),
                    ],
                }),
            }).create();
            webshop.domain = domain;
            webshop.domainUri = domainUri;
            await webshop.save();
            return webshop;
        };
        const get = async (query: string) => {
            const r = Request.buildJson('GET', `/v${Version}/webshop-from-domain?${query}`);
            return (await testServer.test(endpoint, r)).body;
        };
        const getLabels = (webshop: { meta: WebshopMetaData } | null) =>
            webshop?.meta.seatingPlans[0].masterplan!.elements.map((e) => e.label.toString());

        // One webshop on a custom domain
        const single = 'single-' + organization.id + '.example.com';
        const webshop = await createWebshop(single, null);
        expect(getLabels((await get('domain=' + single)).webshop)).toEqual(['Podium']);

        // On the domain of the platform
        const [platform] = Object.values(STAMHOOFD.domains.webshop!);
        expect(platform).toBeTruthy();
        const { webshop: byUri } = await get('domain=' + platform + '&uri=' + webshop.uri);
        expect(getLabels(byUri)).toEqual(['Podium']);

        // Several webshops on a custom domain
        const several = 'several-' + organization.id + '.example.com';
        await createWebshop(several, 'first');
        await createWebshop(several, 'second');
        const { webshops } = await get('domain=' + several);
        expect(webshops.map(getLabels)).toEqual([['Podium'], ['Podium']]);
    });
});
