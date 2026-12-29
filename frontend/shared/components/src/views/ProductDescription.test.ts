import { RichText } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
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

function renderLimited() {
    const onExpand = vi.fn();
    const description = RichText.create({ html: `${'<p>Tekst</p>'.repeat(50)}<p><a href="https://example.com">Meer info</a></p>`, text: 'Tekst' });
    const screen = render(ProductDescription, {
        props: { description, maxHeight: 200, onExpand },
        global: { config: { globalProperties: { $t: (value: string) => value } as any } },
    });
    return { screen, onExpand, visiblePart: document.querySelector<HTMLElement>('.visible-part')! };
}

test('cuts off a limited description until the button is clicked', async () => {
    const { screen, onExpand, visiblePart } = renderLimited();
    expect(visiblePart.offsetHeight).toBe(200);

    await screen.getByTestId('expand-description-button').click();
    expect(onExpand).toHaveBeenCalledTimes(1);

    await screen.rerender({ maxHeight: undefined });
    expect(visiblePart.offsetHeight).toBe(visiblePart.scrollHeight);
    expect(document.querySelector('[data-testid=expand-description-button]')).toBeNull();
});

test('shows the whole description when a link in the hidden part gets the focus', () => {
    const { onExpand, visiblePart } = renderLimited();
    visiblePart.querySelector('a')!.focus();
    expect(onExpand).toHaveBeenCalledTimes(1);
});

test('moves the focus to the description when the button is used with the keyboard', async () => {
    const { onExpand, visiblePart } = renderLimited();
    // Like the click of the Enter key
    document.querySelector<HTMLElement>('[data-testid=expand-description-button]')!.click();
    await vi.waitFor(() => expect(document.activeElement).toBe(visiblePart));
    expect(onExpand).toHaveBeenCalled();
});
