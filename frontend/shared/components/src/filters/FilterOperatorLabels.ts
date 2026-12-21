/**
 * The labels of the operators that several filter types share, so the number and text filters use the same words in
 * their views and in the operator menus of their pills.
 */
export function getSharedOperatorLabels() {
    return {
        equals: $t('Gelijk aan'),
        notEquals: $t('Niet gelijk aan'),
    };
}
