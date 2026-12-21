import { expect, test } from 'vitest';

// Vite lists the files at build time, so this also works in browser mode
const componentFiles = Object.keys(import.meta.glob('./**/*.vue'));

test('finds the components of the library', () => {
    expect(componentFiles.length).toBeGreaterThan(0);
});

test('every component file name starts with ST', () => {
    const withoutPrefix = componentFiles.filter(file => !/^ST[A-Z]/.test(file.split('/').pop()!));
    expect(withoutPrefix).toEqual([]);
});

const componentSources = import.meta.glob<string>('./**/*.vue', { query: '?raw', import: 'default', eager: true });

/**
 * The class of a component: STListItem has st-list-item. Its parts and states start with it, such as st-button-spinner.
 * Derived from the file name, so every capital starts a new word.
 */
function componentClass(file: string) {
    return file.split('/').pop()!.replace('.vue', '').replace(/^ST/, 'st').replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
}

const componentClasses = Object.keys(componentSources).map(componentClass);

/** The component a class belongs to: the longest component class it equals or starts with, such as STListItem for st-list-item. */
function ownerOf(className: string) {
    return componentClasses
        .filter(component => className === component || className.startsWith(component + '-'))
        .sort((a, b) => b.length - a.length)[0];
}

/**
 * Selectors with the class of another component that a component may still use, with the reason. Only for what a prop,
 * slot or context cannot express yet. A line that contains one of them is skipped.
 */
const allowed: Record<string, string[]> = {
    // A single button fills the toolbar of a small view. Legacy views with st-view markup use STToolbar too, so this
    // becomes a context from STView once those views use STView (STA-1905).
    './navigation/STToolbar.vue': [':where(.st-view.small, .st-view:has(> main.small)) > &'],
};

test('no component styles another component through its class', () => {
    const violations: string[] = [];
    for (const [file, source] of Object.entries(componentSources)) {
        const own = componentClass(file);
        const styles = [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
            // Comments, but not the // of a URL
            .map(match => match[1].replace(/\/\*[\s\S]*?\*\/|(?<![:(])\/\/[^\n]*/g, ''))
            .join('\n');
        for (const line of styles.split('\n')) {
            if (allowed[file]?.some(selector => line.includes(selector))) {
                continue;
            }
            // :deep, :slotted and :global reach into child components or the whole page. The class of another component
            // anywhere in a selector styles that component, as a child, a sibling or its context, also inside :has().
            // Checked per line: a :deep( whose st- class is on the next line is only caught for another component's class.
            const reachesIntoChild = /:(?:deep|slotted|global)\([^{]*\.st-/.test(line);
            const otherClasses = [...line.matchAll(/\.(st-[a-z0-9-]+)/g)]
                .map(match => match[1])
                .filter((className) => {
                    const owner = ownerOf(className);
                    return owner && owner !== own;
                });
            if (reachesIntoChild || otherClasses.length) {
                violations.push(`${file}: ${line.trim()}`);
            }
        }
    }
    expect(violations).toEqual([]);
});
