export const Store = {
  KEYS: {
    CURRENT_TRIP: 'trip_current',
    QUEUE: 'trip_queue',
    SETTINGS: 'trip_settings',
    HISTORY: 'trip_history',
    PRESETS: 'trip_presets'
  },

  getActiveTrip() {
    const data = localStorage.getItem(this.KEYS.CURRENT_TRIP);
    return data ? JSON.parse(data) : null;
  },

  saveActiveTrip(tripData) {
    localStorage.setItem(this.KEYS.CURRENT_TRIP, JSON.stringify(tripData));
  },

  clearActiveTrip() {
    localStorage.removeItem(this.KEYS.CURRENT_TRIP);
  },

  getQueue() {
    const data = localStorage.getItem(this.KEYS.QUEUE);
    return data ? JSON.parse(data) : [];
  },

  addToQueue(trip) {
    const queue = this.getQueue();
    queue.push(trip);
    localStorage.setItem(this.KEYS.QUEUE, JSON.stringify(queue));
  },

  setQueue(queue) {
    localStorage.setItem(this.KEYS.QUEUE, JSON.stringify(queue));
  },

  getPresets() {
    const data = localStorage.getItem(this.KEYS.PRESETS);
    if (data) return JSON.parse(data);
    
    // Default Mustang-themed Presets
    return [
      { id: 'p1', name: '🏢 Werk', mode: 'business' },
      { id: 'p2', name: '🤝 Klant', mode: 'business' },
      { id: 'p3', name: '🏠 Thuis', mode: 'business' },
      { id: 'p4', name: '🏋️ Sportschool', mode: 'private' }
    ];
  },

  savePreset(preset) {
    const list = this.getPresets();
    list.push({ ...preset, id: Date.now().toString() });
    localStorage.setItem(this.KEYS.PRESETS, JSON.stringify(list));
  },

  deletePreset(id) {
    const list = this.getPresets().filter(p => p.id !== id);
    localStorage.setItem(this.KEYS.PRESETS, JSON.stringify(list));
  },

  getHistory() {
    const data = localStorage.getItem(this.KEYS.HISTORY);
    return data ? JSON.parse(data) : [];
  },

  addToHistory(trip) {
    const list = this.getHistory();
    // Add to top
    list.unshift(trip);
    // Keep last 50
    if (list.length > 50) list.pop();
    localStorage.setItem(this.KEYS.HISTORY, JSON.stringify(list));
  },

  getSettings() {
    const defaults = {
      lastOdometer: 0,
      privateKmYear: 0,
      webhookUrl: 'https://script.google.com/macros/s/AKfycbwVO7DuRY2t6yeY9ixJ4j1X2Gb9q4wcVng3AAnmDM9Iw6xPnwG89SaDQ7L-5A752WTr/exec'
    };
    const data = localStorage.getItem(this.KEYS.SETTINGS);
    return data ? { ...defaults, ...JSON.parse(data) } : defaults;
  },

  saveSettings(settings) {
    localStorage.setItem(this.KEYS.SETTINGS, JSON.stringify(settings));
  }
};
