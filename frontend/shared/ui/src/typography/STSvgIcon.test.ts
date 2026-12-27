import { expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { parseSvgIcon } from './parseSvgIcon.ts';
import STSvgIcon from './STSvgIcon.vue';

const namespaces = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';

function renderIcon(content: string, attributes = 'viewBox="0 0 24 24"') {
    const { container } = render(STSvgIcon, { props: { svg: `<svg ${namespaces} ${attributes}>${content}</svg>` } });
    return container.querySelector('svg');
}

test('draws the shapes in the color of the text', () => {
    const svg = renderIcon('<g transform="translate(1 1)"><path d="M0 0h4v4z" fill="#f00"/></g><circle cx="12" cy="12" r="5" fill="none" stroke="blue" stroke-width="2"/>')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg.querySelector('g')!.getAttribute('transform')).toBe('translate(1 1)');
    expect(svg.querySelector('path')!.getAttribute('fill')).toBe('currentColor');
    const circle = svg.querySelector('circle')!;
    expect(circle.getAttribute('fill')).toBe('none');
    expect(circle.getAttribute('stroke')).toBe('currentColor');
    expect(circle.getAttribute('stroke-width')).toBe('2');
});

test('keeps an outline that is set on the svg, in a style or in a class', () => {
    expect(renderIcon('<path d="M0 0h4"/>', 'viewBox="0 0 24 24" fill="none" stroke="#000"')!.getAttribute('fill')).toBe('none');
    expect(renderIcon('<path style="fill:none;stroke:#123456" d="M0 0h4"/>')!.querySelector('path')!.getAttribute('fill')).toBe('none');
    const path = renderIcon('<style>.a{fill:none;stroke:red;stroke-width:3px}</style><path class="a" d="M0 0h4"/>')!.querySelector('path')!;
    expect(path.getAttribute('fill')).toBe('none');
    expect(path.getAttribute('stroke')).toBe('currentColor');
    expect(path.getAttribute('stroke-width')).toBe('3px');
});

test('a class goes before a tag, whatever comes last in the style', () => {
    const path = renderIcon('<style>#b{stroke-width:3} .a, .c{fill:none;stroke-width:2} path{fill:red;stroke-width:1}</style><path id="b" class="a" d="M0 0h4"/>')!.querySelector('path')!;
    expect(path.getAttribute('fill')).toBe('none');
    expect(path.getAttribute('stroke-width')).toBe('3');
});

test('keeps the shapes in a link or a switch', () => {
    expect(renderIcon('<switch><foreignObject/><g><path d="M0 0h4"/></g></switch><a href="/svg"><circle r="4"/></a>')!.querySelectorAll('path, circle').length).toBe(2);
});

test('uses the size of an svg without a viewBox', () => {
    expect(renderIcon('<path d="M0 0h4"/>', 'width="48px" height="32"')!.getAttribute('viewBox')).toBe('0 0 48 32');
    expect(renderIcon('<path d="M0 0h4"/>', 'viewBox="" width="48px" height="32"')!.getAttribute('viewBox')).toBe('0 0 48 32');
});

const attacks = [
    ['a script', '<script>window.svgAttack()</script>'],
    ['an event handler on a shape', '<path d="M1 1h1" onclick="window.svgAttack()" onmouseover="window.svgAttack()"/>'],
    ['html in a foreignObject', '<foreignObject width="9" height="9"><img xmlns="http://www.w3.org/1999/xhtml" src="x" onerror="window.svgAttack()"/><iframe xmlns="http://www.w3.org/1999/xhtml" srcdoc="&lt;script&gt;parent.svgAttack()&lt;/script&gt;"/></foreignObject>'],
    ['html without a namespace trick', '<img xmlns="http://www.w3.org/1999/xhtml" src="x" onerror="window.svgAttack()"/>'],
    ['a javascript link', '<a xlink:href="javascript:window.svgAttack()"><path d="M1 1h1"/></a>'],
    ['an animated link', '<a><animate attributeName="href" values="javascript:window.svgAttack()"/><set attributeName="onmouseover" to="window.svgAttack()"/></a>'],
    ['an external image', '<image href="/svg-attack.png"/><image xlink:href="/svg-attack.png"/>'],
    ['an external use', '<use href="/svg-attack.svg#a"/>'],
    ['a data use', '<use href="data:image/svg+xml,&lt;svg id=\'a\' onload=\'window.svgAttack()\'/&gt;#a"/>'],
    ['an external paint', '<path d="M1 1h1" fill="url(/svg-attack.svg#a)" style="stroke:url(/svg-attack.svg#b);background:url(/svg-attack.png)" filter="url(/svg-attack.svg#c)"/>'],
    ['external styles', '<style>@import url(/svg-attack.css); * { background: url(/svg-attack.png); fill: url(/svg-attack.svg#a) }</style>'],
];

test.each(attacks)('%s never reaches the page', async (_, content) => {
    const attack = vi.fn();
    Object.assign(window, { svgAttack: attack });
    onTestFinished(() => {
        Reflect.deleteProperty(window, 'svgAttack');
    });

    const svg = renderIcon(content + '<path d="M0 0h4v4z"/>', 'viewBox="0 0 24 24" onload="window.svgAttack()" onclick="window.svgAttack()"')!;
    for (const element of [svg, ...svg.querySelectorAll('*')]) {
        expect(['svg', 'g', 'path']).toContain(element.localName);
        expect(element.namespaceURI).toBe('http://www.w3.org/2000/svg');
        for (const { name, value } of element.attributes) {
            expect(name).not.toMatch(/^on|href|style|filter|^id$/i);
            expect(value).not.toMatch(/url\(|javascript:|svg-attack/i);
        }
        element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        element.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    }

    await new Promise(resolve => setTimeout(resolve, 50));
    expect(attack).not.toHaveBeenCalled();
    expect(performance.getEntriesByType('resource').filter(entry => entry.name.includes('svg-attack'))).toEqual([]);
});

test.each([
    'none', 'transparent', 'rgba(0, 0, 0, 0)', 'rgb(0 0 0 / 0%)', 'hsla(0, 0%, 0%, 0.0)', '#0000', '#ffffff00',
])('a shape with the invisible color %s stays invisible', (fill) => {
    expect(renderIcon(`<path d="M0 0h4" fill="${fill}"/>`)!.querySelector('path')!.getAttribute('fill')).toBe('none');
});

test.each(['#000', '#ff0000', 'rgb(0, 0, 0)', 'rgb(0 0 0)', 'rgba(0, 0, 0, 0.5)', 'hsl(0, 100%, 0%)', 'white'])('a shape with the color %s gets the color of the icon', (fill) => {
    expect(renderIcon(`<path d="M0 0h4" fill="${fill}"/>`)!.querySelector('path')!.getAttribute('fill')).toBe('currentColor');
});

test('ignores selectors that are not plain, also when they are no valid selector for the shapes', () => {
    const svg = renderIcon('<style>@namespace s url(http://www.w3.org/2000/svg); s|path{fill:none} path:has(g){fill:none} .a{stroke:red}</style><path class="a" d="M0 0h4"/>')!;
    expect(svg.querySelector('path')!.getAttribute('fill')).toBeNull();
    expect(svg.querySelector('path')!.getAttribute('stroke')).toBe('currentColor');
});

test.each([
    ['nested too deep', '<g>'.repeat(5000) + '<path d="M0 0h4"/>' + '</g>'.repeat(5000)],
    ['with too many shapes', '<path/>'.repeat(2000)],
    ['with too many style rules', `<style>${'*{}'.repeat(2000)}</style><path d="M0 0h4"/>`],
    ['with one style rule for too many classes', `<style>${'.a,'.repeat(2000)}.a{}</style><path d="M0 0h4"/>`],
    ['that is too long', `<path d="${'M0 0h1'.repeat(20_000)}"/>`],
])('shows nothing for an svg %s, without making the page slow', (_, content) => {
    const start = performance.now();
    expect(renderIcon(content)).toBeNull();
    expect(performance.now() - start).toBeLessThan(500);
});

test('leaves out dashes and nested selectors, which could freeze the page', () => {
    const path = renderIcon('<style>g path{fill:none}</style><g><path d="M0 0h4" stroke="red" stroke-dasharray=".00008"/></g>')!.querySelector('path')!;
    expect(path.hasAttribute('stroke-dasharray')).toBe(false);
    expect(path.hasAttribute('fill')).toBe(false);
});

test.each([
    ['other text', 'geen svg'],
    ['html', '<html><body><svg><path d="M0 0h4"/></svg></body></html>'],
    ['broken xml', `<svg ${namespaces}><path d="M0 0h4">`],
    ['an svg without shapes', `<svg ${namespaces}><text>tekst</text><g></g></svg>`],
    ['only an embedded photo', `<svg ${namespaces}><image href="data:image/png;base64,AAAA"/></svg>`],
])('shows nothing for %s', (_, svg) => {
    expect(parseSvgIcon(svg)).toBeNull();
    expect(render(STSvgIcon, { props: { svg } }).container.querySelector('svg')).toBeNull();
});
