import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { waitForAnimationEnd } from './page/TableHelper.js';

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
    const frame = view.locator('.st-image-cropper-frame');
    return {
        view,
        frame,
        /** Drags the top edge down to half of the frame */
        cropTopHalf: async () => {
            // The mouse misses the edge while the view is still sliding in
            await expect(frame).toBeVisible();
            await waitForAnimationEnd(frame);
            const box = (await frame.boundingBox())!;
            await page.mouse.move(box.x + box.width / 2, box.y);
            await page.mouse.down();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
            await page.mouse.up();
        },
        reset: view.getByTestId('reset-crop-button'),
        zoomIn: view.getByRole('button', { name: 'Inzoomen' }),
        save: view.getByTestId('save-button'),
        /** The size of the photo on the screen, compared to its real size */
        scale: () => photo.evaluate(image => image.getBoundingClientRect().width / (image as HTMLImageElement).naturalWidth),
        photoWidth: () => photo.evaluate(image => (image as HTMLImageElement).naturalWidth),
    };
}
