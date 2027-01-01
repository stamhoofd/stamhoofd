/**
 * More granular access rights to specific things in the system
 */
export enum PermissionsResourceType {
    Webshops = 'Webshops',
    Groups = 'Groups',
    GroupCategories = 'GroupCategories',
    OrganizationTags = 'OrganizationTags',
    RecordCategories = 'RecordCategory',
    Events = 'Events',

    /**
     * All events of an organization with a certain type. Creating events needs the EventWrite access right, or full access.
     */
    EventTypes = 'EventTypes',

    /**
     * Sending emails and other communication via a sender and viewing the history of sent messages
     */
    Senders = 'Senders',
}
