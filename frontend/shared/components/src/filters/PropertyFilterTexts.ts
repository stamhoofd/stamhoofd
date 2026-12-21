/**
 * The texts of the checkboxes that decide when a questionnaire or question is asked, about members, orders or something else.
 */
export type PropertyFilterTexts = {
    onlySomeTitle: string;
    onlySomeDescription: string;
    optionalDescription: string;
    /** Accessible name of the dropdown of “Optioneel”. */
    optionalDropdownLabel: string;
    optionalForEveryone: string;
    optionalForSome: string;
    optionalForNobody: string;
};

export type PropertyFilterSubject = 'questionnaire' | 'question';
export type PropertyFilterAudience = 'members' | 'orders' | 'other';

export function getPropertyFilterTexts(subject: PropertyFilterSubject, audience: PropertyFilterAudience): PropertyFilterTexts {
    const questionnaire = subject === 'questionnaire';

    switch (audience) {
        case 'members':
            return {
                onlySomeTitle: $t('Enkel voor sommige leden'),
                onlySomeDescription: questionnaire ? $t('Andere leden krijgen deze vragenlijst niet te zien.') : $t('Andere leden krijgen deze vraag niet te zien.'),
                optionalDescription: questionnaire ? $t('Leden kunnen deze vragenlijst overslaan.') : $t('Leden kunnen deze vraag leeg laten.'),
                optionalDropdownLabel: $t('Voor wie is dit optioneel?'),
                optionalForEveryone: $t('Voor iedereen'),
                optionalForSome: $t('Voor sommige leden'),
                optionalForNobody: $t('Voor niemand'),
            };
        case 'orders':
            return {
                onlySomeTitle: $t('Enkel voor sommige bestellingen'),
                onlySomeDescription: questionnaire ? $t('Bij andere bestellingen tonen we deze vragenlijst niet.') : $t('Bij andere bestellingen tonen we deze vraag niet.'),
                optionalDescription: questionnaire ? $t('Bestellers kunnen deze vragenlijst overslaan.') : $t('Bestellers kunnen deze vraag leeg laten.'),
                optionalDropdownLabel: $t('Voor welke bestellingen is dit optioneel?'),
                optionalForEveryone: $t('Voor elke bestelling'),
                optionalForSome: $t('Voor sommige bestellingen'),
                optionalForNobody: $t('Voor geen enkele bestelling'),
            };
        case 'other':
            return {
                onlySomeTitle: $t('Enkel in sommige gevallen'),
                onlySomeDescription: questionnaire ? $t('In andere gevallen tonen we deze vragenlijst niet.') : $t('In andere gevallen tonen we deze vraag niet.'),
                optionalDescription: questionnaire ? $t('Deze vragenlijst mag leeg blijven.') : $t('Deze vraag mag leeg blijven.'),
                optionalDropdownLabel: $t('Wanneer is dit optioneel?'),
                optionalForEveryone: $t('%bW'),
                optionalForSome: $t('In sommige gevallen'),
                optionalForNobody: $t('%1Io'),
            };
    }
}
