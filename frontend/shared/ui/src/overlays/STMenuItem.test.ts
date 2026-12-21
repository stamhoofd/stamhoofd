import '@stamhoofd/scss/components/icons.scss';
import '@stamhoofd/scss/components/checkbox.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STMenuItem from './STMenuItem.vue';

test('marks every occurrence of the highlight, ignoring case', () => {
    const screen = render(STMenuItem, { props: { label: 'Leeftijd en leeftijdsgroep', highlight: 'LEEF' } });

    const marks = [...screen.container.querySelectorAll('mark')].map(mark => mark.textContent);
    expect(marks).toEqual(['Leef', 'leef']);
    expect(screen.container.querySelector('.label')?.textContent).toBe('Leeftijd en leeftijdsgroep');
});

test('keeps match positions for characters that get longer when lowercased', () => {
    // 'İ'.toLocaleLowerCase() is two characters long
    const screen = render(STMenuItem, { props: { label: 'İlker Kapoenen', highlight: 'kap' } });

    expect([...screen.container.querySelectorAll('mark')].map(mark => mark.textContent)).toEqual(['Kap']);
    expect(screen.container.querySelector('.label')?.textContent).toBe('İlker Kapoenen');
});

test('marks a query with regular expression characters literally', () => {
    const screen = render(STMenuItem, { props: { label: 'Filtergroep (en/of)', highlight: '(en' } });

    expect([...screen.container.querySelectorAll('mark')].map(mark => mark.textContent)).toEqual(['(en']);
});

test('marks only the highlight range when it has one', () => {
    const screen = render(STMenuItem, { props: { label: 'E-mailadres en e-mail', highlight: 'mail', highlightRange: { start: 0, end: 6 } } });

    expect([...screen.container.querySelectorAll('mark')].map(mark => mark.textContent)).toEqual(['E-mail']);
    expect(screen.container.querySelector('.label')?.textContent).toBe('E-mailadres en e-mail');
});

test('marks nothing for an empty highlight range', () => {
    const screen = render(STMenuItem, { props: { label: 'Huidige inschrijving', highlight: 'ge', highlightRange: null } });

    expect(screen.container.querySelectorAll('mark')).toHaveLength(0);
});

test('keeps the checkbox out of the tab order and the accessibility tree', () => {
    const screen = render(STMenuItem, { props: { label: 'Kapoenen', check: 'checkbox', checked: true } });

    expect(screen.container.querySelector('.checkbox')!.hasAttribute('inert')).toBe(true);
});

test('shows a checkbox on the left or a checkmark on the right, and exposes the state', () => {
    const checkbox = render(STMenuItem, { props: { label: 'Kapoenen', check: 'checkbox', checked: true, count: 24 } });
    const option = checkbox.getByRole('option', { name: 'Kapoenen' }).element();
    expect(option.getAttribute('aria-checked')).toBe('true');
    expect((option.querySelector('input[type=checkbox]') as HTMLInputElement).checked).toBe(true);
    expect(option.querySelector('.count')?.textContent).toBe('24');

    const checkmark = render(STMenuItem, { props: { label: 'Groter dan', check: 'checkmark', checked: false } });
    const unchecked = checkmark.getByRole('option', { name: 'Groter dan' }).element();
    expect(unchecked.getAttribute('aria-checked')).toBe('false');
    expect(unchecked.querySelector('.checkmark')).toBeNull();

    const plain = render(STMenuItem, { props: { label: 'Leeftijd', arrow: true } });
    expect(plain.getByRole('option', { name: 'Leeftijd' }).element().hasAttribute('aria-checked')).toBe(false);
    expect(plain.container.querySelector('.arrow')).not.toBeNull();
});

test('emits one click when the checkbox itself is clicked', async () => {
    const onClick = vi.fn();
    const screen = render(STMenuItem, { props: { label: 'Kapoenen', check: 'checkbox', checked: false, onClick } });

    await screen.getByRole('option').click({ position: { x: 15, y: 15 } });
    expect(onClick).toHaveBeenCalledTimes(1);
    // The parent decides the state
    expect((screen.container.querySelector('input[type=checkbox]') as HTMLInputElement).checked).toBe(false);
});

test('does not emit clicks while disabled', async () => {
    const onClick = vi.fn();
    const screen = render(STMenuItem, { props: { label: 'Wachtlijst', disabled: true, onClick } });

    const option = screen.getByRole('option').element() as HTMLElement;
    option.click();
    expect(onClick).not.toHaveBeenCalled();
    expect(option.getAttribute('aria-disabled')).toBe('true');
});

test('shows content of the left slot between the checkbox and the label', () => {
    const screen = render(STMenuItem, {
        props: { label: 'Kapoenen', check: 'checkbox' },
        slots: { left: () => h('img', { class: 'value-image', alt: '' }) },
    });

    const children = [...screen.container.querySelector('.st-menu-item')!.children].map(child => child.className);
    expect(children.slice(0, 3)).toEqual(['checkbox', 'value-image', 'text']);
});

test('shows the description below the label and includes it in the name of the option', () => {
    const screen = render(STMenuItem, { props: { label: 'Weekend', description: 'vr 14 – zo 16 maart', check: 'checkbox', count: 12, highlight: 'week' } });

    const option = screen.getByRole('option', { name: 'Weekend vr 14 – zo 16 maart' }).element();
    const label = option.querySelector('.label')!;
    const description = option.querySelector('.description')!;
    expect(description.textContent).toBe('vr 14 – zo 16 maart');
    expect(description.getBoundingClientRect().top).toBeGreaterThanOrEqual(label.getBoundingClientRect().bottom);
    // The highlight only marks the label
    expect([...option.querySelectorAll('mark')].map(mark => mark.textContent)).toEqual(['Week']);
    expect(option.querySelector('.count')?.textContent).toBe('12');
});

test('has no description element without a description', () => {
    const screen = render(STMenuItem, { props: { label: 'Kapoenen' } });
    expect(screen.container.querySelector('.description')).toBeNull();
});

test('wraps a long description instead of cutting it off', () => {
    const description = 'ma 21 juli – do 31 juli 2025 · Scouts en Gidsen Sint-Jan Berchmans uit Antwerpen';
    const screen = render({
        components: { STMenuItem },
        setup: () => ({ description }),
        template: '<div style="width: 200px"><STMenuItem label="Groot kamp" :description="description" check="checkbox" :count="1280" /></div>',
    });

    const element = screen.container.querySelector('.description') as HTMLElement;
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
    expect(element.getBoundingClientRect().height).toBeGreaterThan(16);
    expect(screen.container.querySelector('.count')!.getBoundingClientRect().right).toBeLessThanOrEqual(200);
});

test('wraps a long label instead of cutting it off', () => {
    const screen = render({
        components: { STMenuItem },
        template: '<div style="width: 200px"><STMenuItem label="Aantal belangrijke mislukte verzendingen" icon="email" /></div>',
    });

    const label = screen.container.querySelector('.label') as HTMLElement;
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    expect(label.getBoundingClientRect().height).toBe(40);
    expect(screen.container.querySelector('.st-menu-item')!.getBoundingClientRect().right).toBeLessThanOrEqual(200);
});

test('is 32 px high', () => {
    const screen = render(STMenuItem, { props: { label: 'Leeftijd', icon: 'history' } });
    expect(screen.getByRole('option').element().getBoundingClientRect().height).toBe(32);
});

test('is at least 44 px high on touch screens, with a larger checkbox', async () => {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        const screen = render(STMenuItem, { props: { label: 'Kapoenen', check: 'checkbox' } });
        expect(screen.getByRole('option').element().getBoundingClientRect().height).toBe(44);
        expect(screen.container.querySelector('.checkbox label > div > div:first-child')!.getBoundingClientRect().width).toBe(20);
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
});
