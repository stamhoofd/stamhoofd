<template>
    <div class="st-view product-info-view">
        <STNavigationBar :title="product.name.toString()" />
        <main>
            <h1>{{ product.name }}</h1>
            <ImageGallery :images="product.images" />
            <ProductDescription v-if="!product.description.isEmpty" class="description" :description="product.description" />

            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem v-if="product.dateRange" icon="calendar" :label="$t('%ag')" :value="formatDateRange(product.dateRange)" />
                <STDefinitionListItem v-if="product.location" icon="location" :label="$t('%8a')" :value="product.location.name.toString() || product.location.address?.toString()" :description="product.location.name.length ? product.location.address?.toString() : null" />
            </STDefinitionList>
        </main>
    </div>
</template>

<script lang="ts" setup>
import ImageGallery from '@stamhoofd/components/images/ImageGallery.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import ProductDescription from '@stamhoofd/components/views/ProductDescription.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import type { Product, ProductDateRange } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

defineProps<{
    product: Product;
}>();

function formatDateRange(dateRange: ProductDateRange) {
    return Formatter.capitalizeFirstLetter(dateRange.toString());
}
</script>

<style lang="scss">
.product-info-view {
    .description {
        padding-top: 15px;
    }
}
</style>
