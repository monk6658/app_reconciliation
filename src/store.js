import { Capacitor } from '@capacitor/core';
import * as browserStore from './browserStore.js';
import { nativeStore } from './nativeStore.js';

const store = Capacitor.isNativePlatform() ? nativeStore : browserStore;

export const loadLedger = (...args) => store.loadLedger(...args);
export const importRecords = (...args) => store.importRecords(...args);
export const saveRecord = (...args) => store.saveRecord(...args);
export const savePair = (...args) => store.savePair(...args);
export const saveRecords = (...args) => store.saveRecords(...args);
export const resetLedger = (...args) => store.resetLedger(...args);
