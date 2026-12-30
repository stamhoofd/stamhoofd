import { isTranslateCall } from './helpers/translate-call.js';

function isStatic(node) {
    return (node.type === 'Literal' && typeof node.value === 'string')
        || (node.type === 'TemplateLiteral' && node.expressions.length === 0);
}

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Require a literal text or translation key in $t(...).',
        },
        schema: [],
        messages: {
            dynamic: 'Pass a literal text to $t(...). Builds only include the translations whose key is literally in the code, and the translation scripts only find literal texts.',
        },
    },
    create(context) {
        const sourceCode = context.sourceCode;

        const scriptVisitor = {
            CallExpression(node) {
                if (!isTranslateCall(node) || node.arguments.length === 0) {
                    return;
                }

                const text = node.arguments[0];
                const openParen = sourceCode.text.indexOf('(', node.callee.range[1]);
                // The translation scripts don't find $t(('Opslaan'))
                const hasExtraParentheses = sourceCode.text.slice(openParen + 1, text.range[0]).trim().startsWith('(');
                if (!isStatic(text) || hasExtraParentheses) {
                    context.report({ node: text, messageId: 'dynamic' });
                }
            },
        };

        if (sourceCode.parserServices?.defineTemplateBodyVisitor) {
            return sourceCode.parserServices.defineTemplateBodyVisitor(scriptVisitor, scriptVisitor);
        }
        return scriptVisitor;
    },
};
