/**
 * The texts of “Wanneer vragen we dit?” for a questionnaire or a question, about members, orders or something else.
 */
export type PropertyFilterTexts = {
    /** The default, shown below the title by the view: “Standaard krijgt iedereen deze vragenlijst en is ze verplicht.” */
    intro: string;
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
                intro: questionnaire ? $t('Standaard krijgt iedereen deze vragenlijst en is ze verplicht.') : $t('Standaard krijgt iedereen deze vraag.'),
                onlySomeTitle: $t('Enkel voor sommige leden'),
                onlySomeDescription: questionnaire ? $t('Andere leden krijgen deze vragenlijst niet te zien.') : $t('Andere leden krijgen deze vraag niet te zien.'),
                optionalDescription: questionnaire ? $t('Leden kunnen verder zonder deze vragenlijst in te vullen.') : $t('Leden kunnen verder zonder deze vraag in te vullen.'),
                optionalDropdownLabel: $t('Voor wie is dit optioneel?'),
                optionalForEveryone: $t('Voor iedereen'),
                optionalForSome: $t('Voor sommige leden'),
                optionalForNobody: $t('Voor niemand'),
            };
        case 'orders':
            return {
                intro: questionnaire ? $t('Standaard krijgt elke bestelling deze vragenlijst en is ze verplicht.') : $t('Standaard krijgt elke bestelling deze vraag.'),
                onlySomeTitle: $t('Enkel voor sommige bestellingen'),
                onlySomeDescription: questionnaire ? $t('Bij andere bestellingen komt deze vragenlijst niet voor.') : $t('Bij andere bestellingen komt deze vraag niet voor.'),
                optionalDescription: questionnaire ? $t('Men kan verder bestellen zonder deze vragenlijst in te vullen.') : $t('Men kan verder bestellen zonder deze vraag in te vullen.'),
                optionalDropdownLabel: $t('Voor welke bestellingen is dit optioneel?'),
                optionalForEveryone: $t('Voor elke bestelling'),
                optionalForSome: $t('Voor sommige bestellingen'),
                optionalForNobody: $t('Voor geen enkele bestelling'),
            };
        case 'other':
            return {
                intro: questionnaire ? $t('Standaard wordt deze vragenlijst altijd gevraagd en is ze verplicht.') : $t('Standaard wordt deze vraag altijd gevraagd.'),
                onlySomeTitle: $t('Enkel in sommige gevallen'),
                onlySomeDescription: questionnaire ? $t('In andere gevallen wordt deze vragenlijst niet gevraagd.') : $t('In andere gevallen wordt deze vraag niet gevraagd.'),
                optionalDescription: questionnaire ? $t('Men kan verder zonder deze vragenlijst in te vullen.') : $t('Men kan verder zonder deze vraag in te vullen.'),
                optionalDropdownLabel: $t('Wanneer is dit optioneel?'),
                optionalForEveryone: $t('%bW'),
                optionalForSome: $t('In sommige gevallen'),
                optionalForNobody: $t('%1Io'),
            };
    }
}
