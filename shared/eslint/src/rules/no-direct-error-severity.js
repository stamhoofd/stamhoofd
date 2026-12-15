function isReportSeverity(node) {
    while (node.parent.type === 'ConditionalExpression' && node.parent.test !== node) {
        node = node.parent;
    }
    const property = node.parent;
    if (property.type !== 'Property' || property.value !== node || property.computed
        || (property.key.name ?? property.key.value) !== 'severityNumber') return false;

    const options = property.parent;
    const call = options.parent;
    return call.type === 'CallExpression' && call.arguments[0] === options
        && call.callee.type === 'Identifier' && call.callee.name === 'reportException';
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            directSeverity: 'Use reportException() for unexpected failures. Set its severityNumber option for fatal failures.',
        },
    },
    create(context) {
        return {
            MemberExpression(node) {
                if (node.object.type !== 'Identifier' || node.object.name !== 'SeverityNumber') return;
                const severity = node.computed ? node.property.value : node.property.name;
                if (severity !== 'ERROR' && severity !== 'FATAL') return;
                if (isReportSeverity(node)) return;
                context.report({ node, messageId: 'directSeverity' });
            },
        };
    },
};
