import { SimpleError } from '@stamhoofd/common-errors';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { EmailContent, EmailTemplate, EmailTemplateType, Organization, Platform, WebshopMetaData, WebshopPreview } from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import SaveView from '../navigation/SaveView.vue';
import EditEmailTemplatesView from './EditEmailTemplatesView.vue';
import { Multilingual } from '@stamhoofd/structures/webshops/Multilingual.js';

afterEach(() => vi.restoreAllMocks());

test('a failed load shows the error instead of a spinner', async () => {
    const context = new SessionContext(Organization.create({}), Platform.create({}));
    const request = vi.fn().mockRejectedValue(new SimpleError({ code: 'load_failed', message: 'Laden is mislukt' }));
    vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue({ request } as any);

    const result = render(EditEmailTemplatesView, {
        props: { types: [EmailTemplateType.SavedMembersEmail] },
        global: {
            provide: { $context: context, reactive_navigation_pop: vi.fn(), reactive_navigation_present: vi.fn() },
            components: { SaveView, STErrorsDefault, STList, STListItem },
            directives: { tooltip: {} },
            config: { globalProperties: { $t: (key: string) => key } as any },
        },
    });

    await expect.poll(() => request.mock.calls.length).toBe(1);
    await expect.poll(() => result.container.textContent).toContain('Laden is mislukt');
});

test.each([
    { name: 'a multilingual webshop keeps the translations', meta: WebshopMetaData.create({ defaultLanguage: Multilingual }), subject: 'Bestelling', languages: [Language.French] },
    { name: 'a webshop with its own language uses that translation', meta: WebshopMetaData.create({ defaultLanguage: Language.French }), subject: 'Commande', languages: [] },
    { name: 'another webshop uses the language of the organization', meta: WebshopMetaData.create({}), subject: 'Bestelling', languages: [] },
])('a new template of $name', async ({ meta, subject, languages }) => {
    const webshop = WebshopPreview.create({ meta });
    const context = new SessionContext(Organization.create({ language: Language.Dutch, webshops: [webshop] }), Platform.create({}));
    const template = EmailTemplate.create({
        type: EmailTemplateType.OrderConfirmationOnline,
        subject: 'Bestelling',
        language: Language.Dutch,
        translations: new Map([[Language.French, EmailContent.create({ subject: 'Commande' })]]),
    });
    vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue({ request: vi.fn().mockResolvedValue({ data: [template] }) } as any);
    const present = vi.fn();

    const result = render(EditEmailTemplatesView, {
        props: { types: [EmailTemplateType.OrderConfirmationOnline], webshopId: webshop.id, allowEditGenerated: false },
        global: {
            provide: { $context: context, reactive_navigation_pop: vi.fn(), reactive_navigation_present: present },
            components: { SaveView, STErrorsDefault, STList, STListItem },
            directives: { tooltip: {} },
            config: { globalProperties: { $t: (key: string) => key } as any },
        },
    });

    await expect.poll(() => result.container.querySelectorAll('.st-list-item').length).toBe(1);
    result.container.querySelector<HTMLElement>('.st-list-item')!.click();
    await expect.poll(() => present.mock.calls.length).toBe(1);
    const { emailTemplate } = (await present.mock.calls[0][0].components[0].properties.promise()).properties;
    expect(emailTemplate.subject).toBe(subject);
    expect([...emailTemplate.translations.keys()]).toEqual(languages);
});
