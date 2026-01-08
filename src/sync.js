import { Store } from './store.js';

export const Sync = {
  async syncTrip(trip) {
    const settings = Store.getSettings();
    const webhookUrl = settings.webhookUrl;

    if (!webhookUrl) {
      console.warn('No Webhook URL configured. Saving to queue.');
      Store.addToQueue(trip);
      return false; // Not synced
    }

    if (!navigator.onLine) {
      Store.addToQueue(trip);
      return false;
    }

    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        // content-type text/plain avoids CORS preflight in some Apps Script setups, 
        // but application/json is standard. Apps Script often needs special handling.
        // We will use 'no-cors' mode if user faces CORS issues, but 'no-cors' means we can't read response.
        // Standard Apps Script `doPost(e)` handles JSON.
        // We'll try standard JSON first.
        mode: 'no-cors', 
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(trip)
      });
      // With no-cors we can't check response.ok. We assume success if no network error.
      console.log('Synced successfully (or sent via no-cors)');
      
      // Update statistics
      if (trip.type === 'private') {
        const stats = Store.getSettings();
        stats.privateKmYear = (parseFloat(stats.privateKmYear) || 0) + parseFloat(trip.distance);
        Store.saveSettings(stats);
      }
      
      return true;
    } catch (e) {
      console.error('Sync failed', e);
      Store.addToQueue(trip);
      return false;
    }
  },

  async flushQueue() {
    const settings = Store.getSettings();
    if (!navigator.onLine || !settings.webhookUrl) return;

    const queue = Store.getQueue();
    if (queue.length === 0) return;

    const remaining = [];
    for (const trip of queue) {
      try {
        await fetch(settings.webhookUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(trip)
        });
        // Success (or assumed)
         if (trip.type === 'private') {
            const stats = Store.getSettings();
            stats.privateKmYear = (parseFloat(stats.privateKmYear) || 0) + parseFloat(trip.distance);
            Store.saveSettings(stats);
          }
      } catch (e) {
        remaining.push(trip);
      }
    }

    Store.setQueue(remaining);
  },

  initNetworkListener() {
    window.addEventListener('online', () => {
      console.log('Online - flushing queue');
      this.flushQueue();
    });
  },

  async fetchLastOdometer() {
    const settings = Store.getSettings();
    if (!settings.webhookUrl || !navigator.onLine) return null;

    try {
      const response = await fetch(settings.webhookUrl, {
        method: 'GET',
        // Apps Script simple GET usually supports CORS if deployed as 'Anyone'
      });
      
      if (response.ok) {
        const data = await response.json();
        return data.odometer ? parseFloat(data.odometer) : null;
      }
    } catch (e) {
      console.warn('Could not fetch cloud odometer:', e);
    }
    return null;
  }
};
