export interface DiffPart {
    text: string;
    changed: boolean;
}

/** Split two texts in the words they share and the words that are only in one of them. */
export function diffWords(before: string, after: string): { before: DiffPart[]; after: DiffPart[] } {
    const a = before.split(/\s+/).filter(Boolean);
    const b = after.split(/\s+/).filter(Boolean);

    // The length of the longest common list of words, from every pair of positions until the end
    const lengths = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
            lengths[i][j] = a[i] === b[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
        }
    }

    const parts = { before: [] as DiffPart[], after: [] as DiffPart[] };
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
        if (i < a.length && j < b.length && a[i] === b[j]) {
            addWord(parts.before, a[i++], false);
            addWord(parts.after, b[j++], false);
        } else if (j >= b.length || (i < a.length && lengths[i + 1][j] >= lengths[i][j + 1])) {
            addWord(parts.before, a[i++], true);
        } else {
            addWord(parts.after, b[j++], true);
        }
    }
    return parts;
}

function addWord(parts: DiffPart[], word: string, changed: boolean) {
    const last = parts.at(-1);
    if (last?.changed === changed) {
        last.text += ' ' + word;
    } else {
        parts.push({ text: word, changed });
    }
}
