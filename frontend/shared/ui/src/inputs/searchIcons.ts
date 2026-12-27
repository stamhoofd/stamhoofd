import type { IconOption } from './PickedIcon.ts';

/** Without accents and capitals, so “theatre” finds “Théâtre”. */
function normalize(text: string) {
    return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase();
}

function getWords(text: string) {
    return normalize(text).split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 0);
}

/**
 * How well a typed word matches a word of an icon: lower is better, null is no match. With `compounds`, also when the
 * word is only a part of what the user typed.
 */
function matchWord(typed: string, word: string, compounds: boolean) {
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
    // The end of a compound word: “bal” finds “voetbal”. Not the middle: “cola” is no “chocolade”.
    if (typed.length >= 3 && word.endsWith(typed)) {
        return 2;
    }
    // A typed compound word: “ledenvergadering” finds “vergadering”, and “voetbaltornooi” finds “voetbal”
    if (compounds && word.length >= 4 && (typed.startsWith(word) || typed.endsWith(word))) {
        return 3;
    }
    return null;
}

function getBestMatch(typed: string, words: string[], compounds: boolean) {
    let best: number | null = null;
    for (const word of words) {
        const match = matchWord(typed, word, compounds);
        if (match !== null && (best === null || match < best)) {
            best = match;
        }
    }
    return best;
}

function rankIcons<T extends IconOption>(icons: T[], typedWords: string[], { compounds, everyWord }: { compounds: boolean; everyWord: boolean }) {
    const results: { icon: T; missing: number; score: number }[] = [];
    for (const icon of icons) {
        const labelWords = getWords(icon.label);
        const keywords = getWords(icon.keywords);
        let missing = 0;
        let score = 0;
        for (const typed of typedWords) {
            const label = getBestMatch(typed, labelWords, compounds);
            const keyword = getBestMatch(typed, keywords, compounds);
            if (label === null && keyword === null) {
                missing++;
                continue;
            }
            // The same match in the label goes before one in the keywords
            score += Math.min(label === null ? Infinity : label * 2, keyword === null ? Infinity : keyword * 2 + 1);
        }
        if (everyWord ? missing === 0 : missing < typedWords.length) {
            results.push({ icon, missing, score });
        }
    }
    return results.sort((a, b) => a.missing - b.missing || a.score - b.score).map(result => result.icon);
}

/**
 * The icons whose label or keywords match every typed word, best matches first. All icons for an empty query.
 *
 * Users also type the name of what they need the icon for. So without a result it also looks at parts of a compound word
 * (“ledenvergadering”), and at the icons that match only some of the words (“kamp 2026”), the ones with most words first.
 */
export function searchIcons<T extends IconOption>(icons: T[], query: string): T[] {
    const typedWords = getWords(query);
    if (typedWords.length === 0) {
        return icons;
    }
    const results = rankIcons(icons, typedWords, { compounds: false, everyWord: true });
    if (results.length > 0) {
        return results;
    }
    // Without short words such as “en”, which would find anything that starts with it
    return rankIcons(icons, typedWords.filter(word => word.length >= 3), { compounds: true, everyWord: false });
}
