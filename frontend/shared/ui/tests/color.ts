/**
 * The color as it is drawn, as rgb(r, g, b). A browser returns a calculated color in the notation of the calculation,
 * such as oklch(...).
 */
export function drawnColor(color: string): string {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d')!;
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return `rgb(${r}, ${g}, ${b})`;
}
