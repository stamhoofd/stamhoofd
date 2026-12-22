export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Require the g flag in replaceAll and matchAll. Same check as regexp/no-missing-g-flag, which only works with type information.',
        },
        schema: [],
        messages: {
            missingFlag: '{{method}}() throws an error if the regular expression has no g flag.',
        },
    },
    create(context) {
        return {
            'CallExpression[callee.property.name=/^(replaceAll|matchAll)$/]'(node) {
                const pattern = node.arguments[0];
                if (pattern?.regex && !pattern.regex.flags.includes('g')) {
                    context.report({
                        node: pattern,
                        messageId: 'missingFlag',
                        data: { method: node.callee.property.name },
                    });
                }
            },
        };
    },
};
