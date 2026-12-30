/** The color behind an element, which can come from any element around it */
export function getBackgroundColor(element: HTMLElement | null): string {
    for (let current = element; current; current = current.parentElement) {
        const color = getComputedStyle(current).backgroundColor;
        if (color !== 'transparent' && !/^rgba\(.*, 0\)$/.test(color)) {
            return color;
        }
    }
    return '#000000';
}

/**
 * Swaps light and dark in a drawing and keeps its colors, for dark mode. White gets the color of the background. Only uses
 * blend modes: the pixels of an image from another domain can not be read, and Safari has no filters on a canvas.
 */
export function invertImage(image: HTMLImageElement, width: number, height: number, background: string) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const context = canvas.getContext('2d')!;
    const { width: w, height: h } = canvas;
    context.drawImage(image, 0, 0, w, h);
    context.globalCompositeOperation = 'difference';
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, w, h);
    context.globalCompositeOperation = 'color';
    context.drawImage(image, 0, 0, w, h);
    // Not 'lighten': a light color in the drawing would disappear into the background
    context.globalCompositeOperation = 'screen';
    context.fillStyle = background;
    context.fillRect(0, 0, w, h);
    // What was transparent stays transparent
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(image, 0, 0, w, h);
    return canvas;
}
