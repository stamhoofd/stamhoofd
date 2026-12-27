import type { IconOption } from './PickedIcon.ts';

/** Without accents and capitals, so “theatre” finds “Théâtre”. */
function normalize(text: string) {
    return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase();
}

function getWords(text: string) {
    return normalize(text).split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 0);
}

/** How well a typed word matches a word of an icon: lower is better, null is no match. */
function matchWord(typed: string, word: string) {
    if (word === typed) {
        return 0;
    }
    if (word.startsWith(typed)) {
        return 1;
    }
    // The plural or another form of the word: “concerten” finds “concert”
    if (word.length >= 4 && typed.startsWith(word) && typed.length - word.length <= 2) {
        return 1;
    }
    // Part of a compound word: “bal” finds “voetbal”
    if (typed.length >= 3 && word.includes(typed)) {
        return 2;
    }
    return null;
}

function getBestMatch(typed: string, words: string[]) {
    let best: number | null = null;
    for (const word of words) {
        const match = matchWord(typed, word);
        if (match !== null && (best === null || match < best)) {
            best = match;
        }
    }
    return best;
}

/** The icons whose label or keywords contain every typed word, best matches first. All icons for an empty query. */
export function searchIcons<T extends IconOption>(icons: T[], query: string): T[] {
    const typedWords = getWords(query);
    if (typedWords.length === 0) {
        return icons;
    }

    const results: { icon: T; score: number }[] = [];
    for (const icon of icons) {
        const labelWords = getWords(icon.label);
        const keywords = getWords(icon.keywords);
        let score = 0;
        const matches = typedWords.every((typed) => {
            const label = getBestMatch(typed, labelWords);
            const keyword = getBestMatch(typed, keywords);
            if (label === null && keyword === null) {
                return false;
            }
            // The same match in the label goes before one in the keywords
            score += Math.min(label === null ? Infinity : label * 2, keyword === null ? Infinity : keyword * 2 + 1);
            return true;
        });
        if (matches) {
            results.push({ icon, score });
        }
    }
    return results.sort((a, b) => a.score - b.score).map(result => result.icon);
}
