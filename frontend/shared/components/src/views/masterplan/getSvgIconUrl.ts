import { parseSvgIcon } from '@stamhoofd/ui/typography/parseSvgIcon.ts';
import type { SvgShape } from '@stamhoofd/ui/typography/parseSvgIcon.ts';

/** An svg icon in one color as the source of an image, because a canvas can not draw the svg itself. Null for an invalid svg. */
export function getSvgIconUrl(svg: string, color: string): string | null {
    const icon = parseSvgIcon(svg);
    if (!icon) {
        return null;
    }
    const namespace = 'http://www.w3.org/2000/svg';
    const createElement = ({ tag, attributes, children }: SvgShape) => {
        const element = document.createElementNS(namespace, tag);
        for (const [name, value] of Object.entries(attributes)) {
            element.setAttribute(name, value);
        }
        element.append(...children.map(createElement));
        return element;
    };
    // Browsers need a size to draw it on a canvas
    const root = createElement({ tag: 'svg', attributes: { ...icon.attributes, viewBox: icon.viewBox, width: '96', height: '96', color }, children: icon.shapes });
    return 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(root));
}
