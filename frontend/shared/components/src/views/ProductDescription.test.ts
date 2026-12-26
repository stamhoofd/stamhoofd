import { RichText } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import ProductDescription from './ProductDescription.vue';

function renderDescription(description: RichText) {
    render(ProductDescription, { props: { description } });
    return document.querySelector<HTMLElement>('.product-description')!;
}

test('keeps the line breaks of a description without html', () => {
    const element = renderDescription(RichText.create({ text: 'Frietjes <b>groot</b>\n\nMet saus' }));
    expect(element.querySelector('b')).toBeNull();
    expect(element.textContent).toBe('Frietjes <b>groot</b>\n\nMet saus');
    expect(getComputedStyle(element.querySelector('p')!).whiteSpace).toBe('pre-wrap');
});

test('shows the markup of a description', () => {
    const html = '<h2>Menu</h2><ul><li><p><strong>Vegetarisch</strong> mogelijk</p></li></ul>';
    expect(renderDescription(RichText.create({ html, text: 'Menu' })).innerHTML).toBe(html);
});

test('does not render html that is not allowed', () => {
    const element = renderDescription(RichText.create({
        html: '<p>Welkom</p><img src="x" onerror="alert(1)"><p><a href="javascript:alert(1)">klik</a></p>',
        text: 'Welkom klik',
    }));
    expect(element.innerHTML).toBe('<p>Welkom</p><p>klik</p>');
});
