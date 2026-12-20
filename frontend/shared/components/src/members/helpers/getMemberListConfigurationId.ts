export function getMemberListConfigurationId(configurationId: string, context: { group?: { id: string } | null; category?: { id: string } | null }) {
    if (context.group) {
        return configurationId + '-group-' + context.group.id;
    }
    if (context.category) {
        return configurationId + '-category-' + context.category.id;
    }
    return configurationId;
}
