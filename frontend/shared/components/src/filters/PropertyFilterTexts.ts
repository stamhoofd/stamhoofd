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
                onlySomeTitle: $t('%aGK'),
                onlySomeDescription: questionnaire ? $t('%aEp') : $t('%aGW'),
                optionalDescription: questionnaire ? $t('%aEy') : $t('%aFO'),
                optionalDropdownLabel: $t('%aFW'),
                optionalForEveryone: $t('%aEl'),
                optionalForSome: $t('%aGi'),
                optionalForNobody: $t('%aEs'),
            };
        case 'orders':
            return {
                onlySomeTitle: $t('%aGh'),
                onlySomeDescription: questionnaire ? $t('%aFK') : $t('%aFl'),
                optionalDescription: questionnaire ? $t('%aFZ') : $t('%aGp'),
                optionalDropdownLabel: $t('%aFz'),
                optionalForEveryone: $t('%aFw'),
                optionalForSome: $t('%aGC'),
                optionalForNobody: $t('%aF3'),
            };
        case 'other':
            return {
                onlySomeTitle: $t('%aGc'),
                onlySomeDescription: questionnaire ? $t('%aEz') : $t('%aGe'),
                optionalDescription: questionnaire ? $t('%aFP') : $t('%aFv'),
                optionalDropdownLabel: $t('%aGd'),
                optionalForEveryone: $t('%bW'),
                optionalForSome: $t('%aG9'),
                optionalForNobody: $t('%1Io'),
            };
    }
}
