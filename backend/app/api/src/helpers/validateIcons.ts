import { SimpleError } from '@stamhoofd/common-errors';
import { CustomIcon } from '@stamhoofd/structures/files/CustomIcon.js';

/** The name and color end up in class names and styles of other users */
export function validateIcons(items: { icon: CustomIcon | null; color: string | null }[]) {
    for (const { icon, color } of items) {
        if (
            (icon?.name && !/^[a-z0-9-]{1,50}$/.test(icon.name)) ||
            (icon?.svg && icon.svg.length > CustomIcon.maximumSvgLength) ||
            (color !== null && !/^#[0-9a-f]{6}$/i.test(color))
        ) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'icon',
                message: 'Invalid icon or color',
                human: $t('Kies een ander icoon of een andere kleur'),
                statusCode: 400,
            });
        }
    }
}
