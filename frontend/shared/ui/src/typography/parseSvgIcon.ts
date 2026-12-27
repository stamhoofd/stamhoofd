/** A shape of an svg icon, or a group of shapes. */
export type SvgShape = { tag: string; attributes: Record<string, string>; children: SvgShape[] };
export type SvgIcon = { viewBox: string; attributes: Record<string, string>; shapes: SvgShape[] };

const shapeTags = new Set(['g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
const geometryAttributes = ['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'points', 'transform'];
// Without stroke-dasharray: a line with millions of dashes takes seconds to draw
const paintAttributes = [
    'fill', 'stroke', 'fill-rule', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
    'opacity', 'fill-opacity', 'stroke-opacity', 'display', 'visibility',
];

// An icon is drawn in every row of a list. A larger svg could make the page slow, and deeply nested groups could even
// make it crash. The limits are here and not at the upload, so they also protect against an icon that is already saved.
const maximumLength = 100_000;
const maximumDepth = 30;
const maximumShapes = 1000;
const maximumSelectors = 200;

class TooComplexError extends Error {}

type StyleRule = { selector: string; specificity: number; style: CSSStyleDeclaration };

/**
 * The rules of the style elements in the svg, the most specific last: many drawing programs export the fill and stroke
 * as classes. Only for a single tag, class or id, because other selectors can be slow or make matches() throw.
 */
function getStyleRules(root: Element): StyleRule[] {
    const rules: StyleRule[] = [];
    // This document is never shown, so its styles load no other files. `new CSSStyleSheet()` needs Safari 16.4.
    const inertDocument = document.implementation.createHTMLDocument('');
    for (const { textContent } of root.querySelectorAll('style')) {
        const element = inertDocument.createElement('style');
        element.textContent = textContent;
        inertDocument.head.append(element);
        for (const rule of element.sheet?.cssRules ?? []) {
            if (!(rule instanceof CSSStyleRule)) {
                continue;
            }
            for (const selector of rule.selectorText.split(',').map(selector => selector.trim())) {
                if (/^(?:\*|[.#]?[\w-]+)$/.test(selector)) {
                    rules.push({ selector, specificity: ['.', '#'].indexOf(selector[0]), style: rule.style });
                }
            }
        }
    }
    if (rules.length > maximumSelectors) {
        throw new TooComplexError();
    }
    return rules.sort((a, b) => a.specificity - b.specificity);
}

function isInvisible(color: string) {
    if (color.startsWith('#')) {
        // #rgba and #rrggbbaa
        return (color.length === 5 && color.endsWith('0')) || (color.length === 9 && color.endsWith('00'));
    }
    if (!color.endsWith(')')) {
        return ['none', 'transparent'].includes(color.toLowerCase());
    }
    // The transparency comes after a slash, or fourth between commas
    const values = color.slice(color.indexOf('(') + 1, -1);
    const alpha = values.includes('/') ? values.split('/')[1] : values.split(',')[3];
    return alpha !== undefined && parseFloat(alpha) === 0;
}

function readPaint(element: Element, rules: StyleRule[]) {
    const attributes: Record<string, string> = {};
    const matching = rules.filter(rule => element.matches(rule.selector));
    for (const name of paintAttributes) {
        // An inline style goes before a class, which goes before the attribute
        const value = (element as Partial<SVGElement>).style?.getPropertyValue(name)
            || matching.map(rule => rule.style.getPropertyValue(name)).findLast(value => value !== '')
            || element.getAttribute(name);
        if (!value || value === 'inherit') {
            continue;
        }
        if (name === 'fill' || name === 'stroke') {
            // Every color becomes the color of the icon. This also drops links to a gradient or another file.
            attributes[name] = isInvisible(value.trim()) ? 'none' : 'currentColor';
        } else {
            attributes[name] = value;
        }
    }
    return attributes;
}

function readShapes(parent: Element, rules: StyleRule[], depth = 0): SvgShape[] {
    if (depth > maximumDepth) {
        throw new TooComplexError();
    }
    const shapes: SvgShape[] = [];
    for (const element of parent.children) {
        // Illustrator wraps its shapes in a switch, and links are not kept
        const tag = ['a', 'switch'].includes(element.localName) ? 'g' : element.localName;
        const children = tag === 'g' ? readShapes(element, rules, depth + 1) : [];
        if (!shapeTags.has(tag) || (tag === 'g' && children.length === 0)) {
            continue;
        }
        const attributes = readPaint(element, rules);
        for (const name of geometryAttributes) {
            const value = element.getAttribute(name);
            if (value !== null) {
                attributes[name] = value;
            }
        }
        shapes.push({ tag, attributes, children });
    }
    return shapes;
}

/**
 * Reads the shapes of an svg icon, with every color replaced by the color of the text.
 *
 * The result only has the tags and attributes listed above, so it is safe to draw whatever the svg contains: scripts,
 * event handlers, links and other files never get through. Always draw an svg of a user this way, never with `v-html`.
 *
 * White gets the color of the icon too, so a white background becomes a filled square. Dashed lines become solid, and
 * shapes that are drawn with a `use` are left out.
 *
 * Null when it is no svg, is too large or complex for an icon, or has no shapes, such as an svg with only text or an
 * embedded photo.
 */
export function parseSvgIcon(svg: string): SvgIcon | null {
    if (svg.length > maximumLength) {
        return null;
    }
    try {
        return readIcon(svg);
    } catch (error) {
        if (error instanceof TooComplexError) {
            return null;
        }
        throw error;
    }
}

function readIcon(svg: string): SvgIcon | null {
    // The document of a DOMParser never runs scripts and never loads other files, also not through a doctype or entity
    // eslint-disable-next-line secure-coding/no-xxe-injection
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    if (root.localName !== 'svg' || root.querySelector('parsererror')) {
        return null;
    }
    if (root.querySelectorAll('*').length > maximumShapes) {
        return null;
    }
    const rules = getStyleRules(root);
    const shapes = readShapes(root, rules);
    if (shapes.length === 0) {
        return null;
    }
    const width = parseFloat(root.getAttribute('width') ?? '') || 24;
    const height = parseFloat(root.getAttribute('height') ?? '') || 24;
    return {
        viewBox: root.getAttribute('viewBox') || `0 0 ${width} ${height}`,
        attributes: { fill: 'currentColor', ...readPaint(root, rules) },
        shapes,
    };
}
