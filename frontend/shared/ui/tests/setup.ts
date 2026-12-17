import { config } from '@vue/test-utils';
import type { ComponentCustomProperties } from 'vue';
import { installGlobals } from './globals.ts';

const globalProperties: Partial<ComponentCustomProperties> = {};
installGlobals(globalProperties);
config.global.config.globalProperties = globalProperties as ComponentCustomProperties;
