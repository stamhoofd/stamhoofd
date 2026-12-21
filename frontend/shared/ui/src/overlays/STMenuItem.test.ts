import '@stamhoofd/scss/components/icons.scss';
import '@stamhoofd/scss/components/checkbox.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, nextTick } from 'vue';
import { kapoenen } from '../../tests/sampleImages.ts';
import STThumbnail from '../typography/STThumbnail.vue';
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

function renderWithLargeImage(props: { count?: number } = {}) {
    return render(STMenuItem, {
        props: { label: 'Weekend', check: 'checkmark', checked: true, ...props },
        slots: { right: () => h(STThumbnail, { src: kapoenen, size: 'large' }) },
    });
}

test('shows content of the right slot before the checkmark, with 6 px of padding above and below', () => {
    const item = renderWithLargeImage().container.querySelector('.st-menu-item')!;

    const parts = ['text', 'right', 'checkmark'];
    expect([...item.children].map(child => parts.find(part => child.classList.contains(part)))).toEqual(parts);
    const row = item.getBoundingClientRect();
    const thumbnail = item.querySelector('.right > .st-thumbnail')!.getBoundingClientRect();
    expect(thumbnail.width).toBe(36);
    expect(thumbnail.top - row.top).toBe(6);
    expect(row.bottom - thumbnail.bottom).toBe(6);
});

test('has 12 px of padding above and below a large image on touch screens', async () => {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        const item = renderWithLargeImage().container.querySelector('.st-menu-item')!;
        const row = item.getBoundingClientRect();
        const thumbnail = item.querySelector('.right > .st-thumbnail')!.getBoundingClientRect();
        expect(thumbnail.top - row.top).toBe(12);
        expect(row.bottom - thumbnail.bottom).toBe(12);
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
});

test('never shows a count next to a large image', () => {
    const screen = renderWithLargeImage({ count: 12 });

    expect(screen.container.querySelector('.count')).toBeNull();
    expect(screen.getByRole('option').element().textContent).not.toContain('12');
});

test('shows the description below the label and includes it in the name of the option', () => {
    const screen = render(STMenuItem, { props: { label: 'Weekend', description: '14 - 16 mrt 2025', check: 'checkbox', count: 12, highlight: 'week' } });

    const option = screen.getByRole('option', { name: 'Weekend 14 - 16 mrt 2025' }).element();
    const label = option.querySelector('.label')!;
    const description = option.querySelector('.description')!;
    expect(description.textContent).toBe('14 - 16 mrt 2025');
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
    const description = '21 - 31 jul 2025 · Scouts en Gidsen Sint-Jan Berchmans uit Antwerpen';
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

test('has 9 px of padding above and below the text on touch screens', async () => {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        const screen = render(STMenuItem, { props: { label: 'Weekend', description: '11 - 17 nov 2026', check: 'checkbox' } });
        const row = screen.getByRole('option').element().getBoundingClientRect();
        const text = screen.container.querySelector('.text')!.getBoundingClientRect();
        expect(text.top - row.top).toBe(9);
        expect(row.bottom - text.bottom).toBe(9);
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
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

function pointer(target: Element, type: string, init: PointerEventInit = {}) {
    target.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', bubbles: true, isPrimary: true, ...init }));
}

const pressed = ['1', 'matrix(0.8, 0, 0, 0.8, 0, 0)'];
const released = ['0', 'none'];

/** The opacity of the pressed background and the transform of the checkbox, once their transitions have finished. */
async function pressedStyles(row: Element) {
    await nextTick();
    const box = row.querySelector('.checkbox label > div > div:first-child')!;
    const read = () => [getComputedStyle(row, '::before').opacity, getComputedStyle(box).transform];
    // Reading the styles starts the transitions
    read();
    document.getAnimations().forEach(animation => animation.finish());
    return read();
}

async function scrollTo(element: Element, top: number) {
    const scrolled = new Promise(resolve => element.addEventListener('scroll', resolve, { once: true }));
    element.scrollTop = top;
    await scrolled;
}

test.each(['pointerup', 'pointercancel'])('shows a pressed background and checkbox while a finger is down, until %s', async (end) => {
    const screen = render(STMenuItem, { props: { label: 'Kapoenen', check: 'checkbox' } });
    const row = screen.getByRole('option').element();
    expect(await pressedStyles(row)).toEqual(released);

    pointer(row, 'pointerdown');
    expect(await pressedStyles(row)).toEqual(pressed);

    pointer(row, end);
    expect(await pressedStyles(row)).toEqual(released);
});

test('ends the pressed state when a scroll moves the item, but not for the 1 px scroll of the iOS fix', async () => {
    const screen = render({
        components: { STMenuItem },
        template: '<div class="list" style="height: 60px; overflow: auto"><STMenuItem label="Kapoenen" check="checkbox" /><div style="height: 500px" /></div>',
    });
    const list = screen.container.querySelector('.list')!;
    const row = screen.getByRole('option').element();

    pointer(row, 'pointerdown');
    await scrollTo(list, 1);
    expect(await pressedStyles(row)).toEqual(pressed);

    await scrollTo(list, 30);
    expect(await pressedStyles(row)).toEqual(released);
});

test('ends the pressed state when the finger moves away', async () => {
    const screen = render(STMenuItem, { props: { label: 'Kapoenen', check: 'checkbox' } });
    const row = screen.getByRole('option').element();

    pointer(row, 'pointerdown', { clientX: 10, clientY: 10 });
    pointer(row, 'pointermove', { clientX: 12, clientY: 14 });
    expect(await pressedStyles(row)).toEqual(pressed);

    pointer(row, 'pointermove', { clientX: 10, clientY: 30 });
    expect(await pressedStyles(row)).toEqual(released);
});

test('shows no pressed state when disabled', async () => {
    const screen = render(STMenuItem, { props: { label: 'Kapoenen', check: 'checkbox', disabled: true } });
    const row = screen.getByRole('option').element();

    pointer(row, 'pointerdown');
    expect(await pressedStyles(row)).toEqual(released);
});
