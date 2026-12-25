import type { Page } from '@playwright/test';

/** 1200 × 900 pixels, red with a blue square in the middle */
export async function createPhoto(page: Page) {
    const base64 = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 1200;
        canvas.height = 900;
        const context = canvas.getContext('2d')!;
        context.fillStyle = 'red';
        context.fillRect(0, 0, 1200, 900);
        context.fillStyle = 'blue';
        context.fillRect(450, 300, 300, 300);
        return canvas.toDataURL('image/jpeg').split(',')[1];
    });
    return { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') };
}

/** The view that crops a photo before it is uploaded */
export function getImageEditor(page: Page) {
    const view = page.getByTestId('save-view').filter({ has: page.getByRole('group', { name: 'Foto bijsnijden' }) });
    const photo = view.locator('.st-image-cropper-inside img');
    return {
        view,
        frame: view.locator('.st-image-cropper-frame'),
        reset: view.getByTestId('reset-crop-button'),
        zoomIn: view.getByRole('button', { name: 'Inzoomen' }),
        save: view.getByTestId('save-button'),
        /** The size of the photo on the screen, compared to its real size */
        scale: () => photo.evaluate(image => image.getBoundingClientRect().width / (image as HTMLImageElement).naturalWidth),
        photoWidth: () => photo.evaluate(image => (image as HTMLImageElement).naturalWidth),
    };
}
