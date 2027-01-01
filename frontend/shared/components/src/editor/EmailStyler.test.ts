import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { expect, test } from 'vitest';
import { createInfoTable, InfoTable } from './EditorInfoTable.ts';
import { createLinkButton, LinkButton } from './EditorLinkButton.ts';
import { EmailStyler } from './EmailStyler.ts';

const link = 'https://example.com/activiteiten/2027/repetitie/1?a=1&b=2';
const content = {
    type: 'doc',
    content: [
        createInfoTable([
            { label: 'Wanneer', value: 'Dinsdag 12 januari\n19:30 - 22:00' },
            { label: 'Waar', value: '<b>De Kring</b>', description: 'Kerkstraat 12' },
        ]),
        createLinkButton('Laat weten of je komt', link),
    ],
};

function createEditor(content: string | object) {
    return new Editor({ extensions: [StarterKit, InfoTable, LinkButton], content });
}

test('a table with information and a link button keep their styles and link in the email', async () => {
    const { html } = await EmailStyler.format(createEditor(content).getHTML(), 'Kom je?');
    const page = new DOMParser().parseFromString(html, 'text/html');

    const table = page.querySelector<HTMLElement>('.info-table')!;
    expect(table.style.border).toContain('1px solid');
    expect([...table.querySelectorAll('tr')].map(row => row.querySelector('td')!.style.borderBottom !== '')).toEqual([true, false]);
    // Names are text, never HTML
    expect(table.querySelector('b')).toBeNull();
    expect(table.textContent).toContain('<b>De Kring</b>');

    const button = page.querySelector<HTMLAnchorElement>('a.button')!;
    expect(button.getAttribute('href')).toBe(link);
    // As wide as the text, also on a computer
    expect(button.style.display).not.toBe('block');
    expect(button.closest('table')!.getAttribute('width')).toBeNull();
});

test('the text version puts every value on its own line', async () => {
    const { text } = await EmailStyler.format(createEditor(content).getHTML(), 'Kom je?');
    expect(text.split('\n').map(line => line.trim()).filter(line => !!line)).toEqual([
        'Wanneer: Dinsdag 12 januari',
        '19:30 - 22:00',
        'Waar: <b>De Kring</b>',
        'Kerkstraat 12',
        `Laat weten of je komt (${link})`,
    ]);
});

test('both blocks survive being copied as HTML', () => {
    const html = createEditor(content).getHTML();
    expect(createEditor(html).getJSON().content!.slice(0, 2)).toEqual(content.content);
});
