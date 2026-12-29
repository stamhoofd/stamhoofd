import type { Product } from '@stamhoofd/structures';

/**
 * The description of a product for a list that only shows its first lines: without the empty lines between paragraphs
 */
export function getProductShortDescription(product: Product): string {
    return product.description.text.trim().replace(/\s*\n\s*/g, '\n');
}
