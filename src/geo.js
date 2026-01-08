export const Geo = {
  getCurrentPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject('No Geo Support');
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      });
    });
  },

  watchPosition(onUpdate, onError) {
    if (!navigator.geolocation) return null;
    return navigator.geolocation.watchPosition(
      onUpdate, 
      onError || console.error, 
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
        distanceFilter: 10 // Update every 10 meters
      }
    );
  },

  stopWatching(watchId) {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  },

  // Haversine formula for distance in km
  calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Radius of the earth in km
    const dLat = this.deg2rad(lat2 - lat1);
    const dLon = this.deg2rad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.deg2rad(lat1)) * Math.cos(this.deg2rad(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  },

  deg2rad(deg) {
    return deg * (Math.PI / 180);
  },

  // Smart Distance via OSRM (Open Source Routing Machine)
  async calculateRouteDistance(startLat, startLon, endLat, endLon) {
    try {
      // OSRM Public Demo Server (Great for small personal projects)
      // Format: /route/v1/driving/{lon},{lat};{lon},{lat}?overview=false
      const url = `https://router.project-osrm.org/route/v1/driving/${startLon},${startLat};${endLon},${endLat}?overview=false`;
      
      const response = await fetch(url);
      const data = await response.json();
      
      if (data.code === 'Ok' && data.routes && data.routes.length > 0) {
        // OSRM returns distance in meters
        return data.routes[0].distance / 1000; // Convert to km
      }
      throw new Error('No route found');
    } catch (e) {
      console.warn('OSRM failed, falling back to Haversine', e);
      return this.calculateDistance(startLat, startLon, endLat, endLon);
    }
  },

  async getAddress(lat, lon) {
    try {
      // Using OpenStreetMap Nominatim
      // IMPORTANT: Respect Usage Policy (User-Agent, max 1 req/sec)
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}`;
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'LeaseRideTracker/1.0'
        }
      });
      const data = await response.json();
      // Heuristic for address format: Street + House Number, City
      const addr = data.address || {};
      const street = addr.road || addr.pedestrian || '';
      const num = addr.house_number || '';
      const city = addr.city || addr.town || addr.village || '';
      
      return `${street} ${num}, ${city}`.trim().replace(/^, /, '').replace(/, $/, '');
    } catch (e) {
      console.error('Geocoding failed', e);
      return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    }
  }
};
