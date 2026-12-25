// The Dutch source texts and their ids in shared/locales for "Doorgaan" and "Volgende"
const nextStepIds = new Set(['%16p', '%19q']);
const nextStepText = /^(?:doorgaan|volgende)\b/i;

function getProperty(object, name) {
    return object.properties.find(property => property.type === 'Property' && !property.computed && (property.key.name ?? property.key.value) === name)?.value;
}

function isNextStepText(node) {
    if (node?.type === 'ConditionalExpression') {
        return isNextStepText(node.consequent) || isNextStepText(node.alternate);
    }
    const text = node?.type === 'CallExpression' && node.callee.name === '$t' ? node.arguments[0] : node;
    const value = text?.type === 'TemplateLiteral' && text.expressions.length === 0 ? text.quasis[0].value.cooked : text?.value;
    return typeof value === 'string' && (nextStepIds.has(value) || nextStepText.test(value));
}

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Require the view action type next for a button that goes to the next step.',
        },
        schema: [],
        messages: {
            useNext: 'This button goes to the next step of a flow. Use { type: \'next\' }, so it gets the same place and look as in other flows.',
        },
    },
    create(context) {
        const visitor = {
            ObjectExpression(node) {
                const type = getProperty(node, 'type');
                if (type?.type !== 'Literal' || !['finish', 'action', 'destructive', 'confirm'].includes(type.value)) {
                    return;
                }
                const text = getProperty(node, 'text');
                if (isNextStepText(text)) {
                    context.report({ node: text, messageId: 'useNext' });
                }
            },
        };

        const services = context.sourceCode.parserServices;
        return services?.defineTemplateBodyVisitor ? services.defineTemplateBodyVisitor(visitor, visitor) : visitor;
    },
};
