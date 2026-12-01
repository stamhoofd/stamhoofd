function isTranslateCall(node) {
    const callee = node.callee;
    if (callee.type === 'Identifier') {
        return callee.name === '$t';
    }
    return callee.type === 'MemberExpression' && !callee.computed && callee.property.name === '$t';
}

export default {
    meta: {
        type: 'layout',
        docs: {
            description: 'Require the translation key of a $t(...) call on the same line as `$t(`.',
        },
        fixable: 'code',
        schema: [],
        messages: {
            multiline: 'Put the translation key on the same line as `$t(`, e.g. $t(\'%a7I\').',
        },
    },
    create(context) {
        const sourceCode = context.sourceCode;
        const text = sourceCode.text;

        function check(node) {
            if (!isTranslateCall(node) || node.arguments.length === 0 || node.optional) {
                return;
            }

            const args = node.arguments;
            const openParen = text.indexOf('(', node.callee.range[1]);
            const closeParen = node.range[1] - 1;

            function gap(start, end, allowed, replacement) {
                return { range: [start, end], text: text.slice(start, end), allowed, replacement };
            }

            // The key must start on the same line as `$t(`. Replacements may go on their own lines,
            // but without them the closing parenthesis also belongs on the same line.
            // Each gap is text the fix collapses; allowed lists its valid contents without whitespace.
            const gaps = [gap(openParen + 1, args[0].range[0], [''], '')];
            if (args.length === 1) {
                gaps.push(gap(args[0].range[1], closeParen, ['', ','], ''));
            }

            if (!gaps.some(({ text }) => text.includes('\n'))) {
                return;
            }

            // Comments or parentheses around the key: report without a fix.
            const fixable = gaps.every(({ text, allowed }) => allowed.includes(text.trim()));

            context.report({
                node,
                messageId: 'multiline',
                fix: fixable
                    ? fixer => gaps.map(({ range, replacement }) => fixer.replaceTextRange(range, replacement))
                    : null,
            });
        }

        const scriptVisitor = {
            CallExpression: check,
        };

        if (sourceCode.parserServices?.defineTemplateBodyVisitor) {
            return sourceCode.parserServices.defineTemplateBodyVisitor(scriptVisitor, scriptVisitor);
        }
        return scriptVisitor;
    },
};
