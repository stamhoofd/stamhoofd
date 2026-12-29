/** Adds a rectangle with a radius for every corner to the current path. Browsers from before 2023 don't have `roundRect` yet. */
export function addRoundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radii: number | number[]) {
    if (typeof context.roundRect === 'function') {
        context.roundRect(x, y, width, height, radii);
        return;
    }
    const [topLeft, topRight, bottomRight, bottomLeft] = Array.isArray(radii) ? radii : [radii, radii, radii, radii];
    const [right, bottom] = [x + width, y + height];
    context.moveTo(x + topLeft, y);
    context.arcTo(right, y, right, bottom, topRight);
    context.arcTo(right, bottom, x, bottom, bottomRight);
    context.arcTo(x, bottom, x, y, bottomLeft);
    context.arcTo(x, y, right, y, topLeft);
    context.closePath();
}
