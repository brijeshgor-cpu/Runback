// Bridge to the native HealthKit plugin (ios/App/App/CapacitorView.swift). Only present inside the
// iOS app; in a browser every check here returns false and the web importer is used instead.
const cap = () => (typeof window !== 'undefined' ? window.Capacitor : null);

export const isNative = () => !!cap()?.isNativePlatform?.();
export const healthKitAvailable = () => isNative() && !!cap()?.isPluginAvailable?.('RunbackHealth');

const call = (method, options = {}) => cap().nativePromise('RunbackHealth', method, options);

/** The plugin, as the sync layer expects it (a test can pass a fake with the same shape). */
export const nativeHealth = {
  isAvailable: () => call('isAvailable').then((r) => !!r.available),
  requestAuthorization: () => call('requestAuthorization'),
  fetchRuns: (opts) => call('fetchRuns', opts),
};
