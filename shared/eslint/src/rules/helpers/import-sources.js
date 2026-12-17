/** Visitors that call check(sourceNode) for every module specifier in a file. */
export function importSourceVisitors(check) {
    function checkSource(source) {
        if (!source || source.type !== 'Literal' || typeof source.value !== 'string') {
            return;
        }
        check(source);
    }

    return {
        ImportDeclaration(node) {
            checkSource(node.source);
        },
        ExportNamedDeclaration(node) {
            checkSource(node.source);
        },
        ExportAllDeclaration(node) {
            checkSource(node.source);
        },
        ImportExpression(node) {
            checkSource(node.source);
        },
        // type Foo = import('@stamhoofd/x').Foo
        TSImportType(node) {
            checkSource(node.source ?? node.argument?.literal);
        },
        // import x = require('@stamhoofd/x')
        TSExternalModuleReference(node) {
            checkSource(node.expression);
        },
        CallExpression(node) {
            if (node.callee.type === 'Identifier' && node.callee.name === 'require') {
                checkSource(node.arguments[0]);
            }
        },
    };
}
