import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { CartItem, Customer, Organization, Product, ProductType, RecordCategory, RecordSettings, RecordTextAnswer, RecordType, TicketPublic, TranslatedString, Webshop, WebshopMetaData, WebshopTicketType } from '@stamhoofd/structures';
import { CustomerSettings } from '@stamhoofd/structures/webshops/CustomerSettings.js';
import { TicketBuilder } from '@stamhoofd/ticket-builder';
import { expect, onTestFinished, test, vi } from 'vitest';

async function buildTicket(answers: string[], { participants = 1, question = 'Vraag' } = {}) {
    const records = answers.map((_, index) => RecordSettings.create({ name: TranslatedString.create(question + ' ' + index), type: RecordType.Textarea }));
    const product = Product.create({
        name: 'Concert',
        type: ProductType.Ticket,
        enableCustomer: true,
        customerSettings: CustomerSettings.create({ recordCategory: RecordCategory.create({ records }) }),
    });
    const items = Array.from({ length: participants }, () => CartItem.create({
        product,
        productPrice: product.prices[0],
        customer: Customer.create({ firstName: 'Noor', lastName: 'Peeters' }),
        recordAnswers: new Map(records.map((settings, index) => [settings.id, RecordTextAnswer.create({ settings, value: answers[index] })])),
    }));
    const webshop = Webshop.create({ products: [product], meta: WebshopMetaData.create({ ticketType: participants > 1 ? WebshopTicketType.SingleTicket : WebshopTicketType.Tickets }) });
    const builder = new TicketBuilder([TicketPublic.create({ secret: 'SECRET', index: 1, total: 1, items })], webshop, Organization.create({ name: 'Theater' }));

    const { downloadFile } = AppManager.shared;
    AppManager.shared.downloadFile = async () => {};
    onTestFinished(() => {
        AppManager.shared.downloadFile = downloadFile;
    });
    let pages = 1;
    builder.document.on('pageAdded', () => pages++);
    const text = vi.spyOn(builder.document, 'text');
    await builder.download();
    return { pages, text: text.mock.calls.map(([value]) => value).join('\n') };
}

test('a PDF ticket contains the answers of the participant', async () => {
    const { pages, text } = await buildTicket(['r0912345', 'Eerste jaar']);
    expect(text).toContain('Vraag 0: r0912345\nVraag 1: Eerste jaar');
    expect(pages).toBe(1);
});

test.each([
    ['a long answer', ['lang antwoord '.repeat(300)]],
    ['an answer with many lines', ['regel\n'.repeat(100)]],
    ['many long answers', Array.from({ length: 12 }, () => 'lang antwoord '.repeat(40))],
])('%s does not push a PDF ticket to the next page', async (_, answers) => {
    const { pages, text } = await buildTicket(answers);
    expect(pages).toBe(1);
    expect(text).toContain('Vraag 0: ');
    expect(text).toContain('…');
});

test('a long question does not hide its answer', async () => {
    const { text } = await buildTicket(['Ja'], { question: 'Ik ga akkoord met de voorwaarden. '.repeat(20) });
    expect(text).toMatch(/Ik ga akkoord.*…: Ja/);
});

test('one ticket for a group only contains the answers when they fit on the page', async () => {
    const answers = ['r0912345', 'Eerste jaar', 'Vegetarisch'];
    const small = await buildTicket(answers, { participants: 4 });
    expect(small.pages).toBe(1);
    expect(small.text.match(/Vraag 0: r0912345/g)).toHaveLength(4);

    const large = await buildTicket(answers, { participants: 15 });
    expect(large.pages).toBe(1);
    expect(large.text).toContain('Noor Peeters');
    expect(large.text).not.toContain('Vraag');
});
