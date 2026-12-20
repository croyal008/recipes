// App settings, kept on this device.
const KEY = 'mise.settings';
export const DEFAULT_CATEGORIES = ['Breakfast', 'Mains', 'Sides', 'Soups & Salads', 'Baking', 'Desserts', 'Drinks', 'Snacks'];

const defaults = () => ({ apiKey: '', proxy: '', categories: [...DEFAULT_CATEGORIES], theme: 'system', sort: 'recent', syncRepo: '', syncToken: '' });
let cache;

export const settings = {
  get() {
    if (!cache) {
      try { cache = { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { cache = defaults(); }
      if (!Array.isArray(cache.categories) || !cache.categories.length) cache.categories = [...DEFAULT_CATEGORIES];
    }
    return cache;
  },
  set(patch) {
    cache = { ...settings.get(), ...patch };
    localStorage.setItem(KEY, JSON.stringify(cache));
    return cache;
  },
};
