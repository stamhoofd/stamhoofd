/** Whether a CallExpression is a `$t(...)` or `something.$t(...)` call. */
export function isTranslateCall(node) {
    const callee = node.callee;
    if (callee.type === 'Identifier') {
        return callee.name === '$t';
    }
    return callee.type === 'MemberExpression' && !callee.computed && callee.property.name === '$t';
}
