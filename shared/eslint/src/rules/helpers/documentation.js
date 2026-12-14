import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

function isExported(node) {
    return (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0;
}

function hasDocumentation(node) {
    return (node.jsDoc ?? []).some(doc => ts.getTextOfJSDocComment(doc.comment)?.trim() || (doc.tags ?? []).length > 0);
}

function isHidden(member) {
    if (ts.isConstructorDeclaration(member) || ts.isIndexSignatureDeclaration(member) || ts.isClassStaticBlockDeclaration(member) || ts.isSemicolonClassElement(member)) {
        return true;
    }

    if (member.name === undefined || ts.isPrivateIdentifier(member.name)) {
        return true;
    }

    return (ts.getCombinedModifierFlags(member) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !== 0;
}

/** What a caller reads or calls on a declaration: the members of interfaces, classes and object types. */
function undocumentedMembers(declaration) {
    let members = [];

    if (ts.isInterfaceDeclaration(declaration) || ts.isClassDeclaration(declaration)) {
        members = declaration.members;
    } else if (ts.isTypeAliasDeclaration(declaration) && ts.isTypeLiteralNode(declaration.type)) {
        members = declaration.type.members;
    }

    return members.filter(member => !isHidden(member) && !hasDocumentation(member)).map(member => member.name.getText());
}

function resolveModule(fromFile, specifier) {
    if (!specifier.startsWith('.')) {
        return null;
    }

    const base = path.resolve(path.dirname(fromFile), specifier).replace(/\.[cm]?js$/, '');

    return [`${base}.ts`, `${base}.tsx`, `${base}.mts`, path.join(base, 'index.ts')].find(candidate => fs.existsSync(candidate)) ?? null;
}

/** A name that comes from a dependency, or that cannot be traced: not ours to document. */
const NOT_OURS = { documented: true, undocumentedMembers: [] };

/**
 * Finds where the names a module exports are declared and whether they are documented there. Reads
 * syntax only, so it works without a compiled project. Follows re-exports through relative imports.
 */
class ModuleReader {
    files = new Map();

    /** @param overrides - The text of files whose content differs from what is on disk. */
    constructor(overrides = new Map()) {
        this.overrides = overrides;
    }

    parse(file) {
        if (!this.files.has(file)) {
            const text = this.overrides.get(file) ?? fs.readFileSync(file, 'utf8');
            this.files.set(file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
        }

        return this.files.get(file);
    }

    describeDeclarations(declarations) {
        return {
            // Overloads and merged declarations count as documented when one of them is.
            documented: declarations.some(declaration => hasDocumentation(ts.isVariableDeclaration(declaration) ? declaration.parent.parent : declaration)),
            undocumentedMembers: [...new Set(declarations.flatMap(undocumentedMembers))],
        };
    }

    /** Whatever `name` refers to inside this file: a declaration, or an import to follow. */
    describeLocal(file, name, seen) {
        const declarations = [];

        for (const statement of this.parse(file).statements) {
            if (ts.isImportDeclaration(statement) && statement.importClause) {
                const bindings = statement.importClause.namedBindings;
                const specifier = bindings && ts.isNamedImports(bindings) ? bindings.elements.find(element => element.name.text === name) : undefined;
                const target = resolveModule(file, statement.moduleSpecifier.text);

                if (specifier) {
                    return (target && this.describe(target, (specifier.propertyName ?? specifier.name).text, seen)) || NOT_OURS;
                }

                if (statement.importClause.name?.text === name) {
                    return (target && this.describe(target, 'default', seen)) || NOT_OURS;
                }

                if (bindings && ts.isNamespaceImport(bindings) && bindings.name.text === name) {
                    return NOT_OURS;
                }
            } else if (ts.isVariableStatement(statement)) {
                declarations.push(...statement.declarationList.declarations.filter(declaration => ts.isIdentifier(declaration.name) && declaration.name.text === name));
            } else if (statement.name?.text === name) {
                declarations.push(statement);
            }
        }

        return declarations.length > 0 ? this.describeDeclarations(declarations) : NOT_OURS;
    }

    /** How the export `name` of this file is documented, or null when the file has no such export. */
    describe(file, name, seen) {
        const key = `${file}\0${name}`;

        if (seen.has(key)) {
            return NOT_OURS;
        }
        seen.add(key);

        return this.exports(file, seen).get(name) ?? null;
    }

    /** Every name this file exports, with how it is documented. */
    exports(file, seen = new Set()) {
        const found = new Map();
        const declared = new Map();
        const stars = [];

        for (const statement of this.parse(file).statements) {
            if (ts.isExportDeclaration(statement)) {
                const target = statement.moduleSpecifier ? resolveModule(file, statement.moduleSpecifier.text) : null;

                if (!statement.exportClause) {
                    if (target) {
                        stars.push(target);
                    }
                } else if (ts.isNamedExports(statement.exportClause)) {
                    for (const element of statement.exportClause.elements) {
                        const source = (element.propertyName ?? element.name).text;

                        found.set(element.name.text, statement.moduleSpecifier
                            ? (target && this.describe(target, source, seen)) || NOT_OURS
                            : this.describeLocal(file, source, seen));
                    }
                } else {
                    found.set(statement.exportClause.name.text, NOT_OURS);
                }
            } else if (ts.isExportAssignment(statement)) {
                found.set('default', ts.isIdentifier(statement.expression) ? this.describeLocal(file, statement.expression.text, seen) : { documented: hasDocumentation(statement), undocumentedMembers: [] });
            } else if (ts.canHaveModifiers(statement) && isExported(statement)) {
                const isDefault = (ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Default) !== 0;
                const declarations = ts.isVariableStatement(statement) ? statement.declarationList.declarations.filter(declaration => ts.isIdentifier(declaration.name)) : [statement];

                for (const declaration of declarations) {
                    const name = isDefault ? 'default' : declaration.name?.text;

                    if (name !== undefined) {
                        declared.set(name, [...(declared.get(name) ?? []), declaration]);
                    }
                }
            }
        }

        for (const [name, declarations] of declared) {
            found.set(name, this.describeDeclarations(declarations));
        }

        for (const target of stars) {
            const key = `${target}\0*`;

            if (seen.has(key)) {
                continue;
            }
            seen.add(key);

            for (const [name, description] of this.exports(target, seen)) {
                if (name !== 'default' && !found.has(name)) {
                    found.set(name, description);
                }
            }
        }

        return found;
    }
}

/**
 * The public names of an entry point that have no TSDoc, and the undocumented members of those that do.
 *
 * @param entryPoint - Absolute path of the entry point.
 * @param text - The content of the entry point, when it differs from what is on disk.
 */
export function findUndocumented(entryPoint, text) {
    const reader = new ModuleReader(text === undefined ? undefined : new Map([[entryPoint, text]]));
    const undocumented = [];

    for (const [name, description] of reader.exports(entryPoint)) {
        if (!description.documented) {
            undocumented.push({ name });
        }

        undocumented.push(...description.undocumentedMembers.map(member => ({ name, member })));
    }

    return undocumented;
}
