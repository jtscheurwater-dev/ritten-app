import { Store } from './store.js';
import { Geo } from './geo.js';
import { Sync } from './sync.js';

// DOM Elements
const els = {
  app: document.getElementById('app'),
  statusText: document.getElementById('status-text'),
  liveDistance: document.getElementById('live-distance'),
  timer: document.getElementById('timer'),
  limitBar: document.getElementById('limit-bar'),
  limitText: document.getElementById('limit-text'),
  startLoc: document.getElementById('start-location'),
  mainBtn: document.getElementById('main-action-btn'),
  presetsContainer: document.getElementById('presets'),
  addPresetBtn: document.getElementById('add-preset-btn'),
  historyBtn: document.getElementById('history-btn'),
  settingsBtn: document.getElementById('settings-btn'),
  historyModal: document.getElementById('history-modal'),
  historyList: document.getElementById('history-list'),
  modeBusiness: document.getElementById('mode-business'),
  modePrivate: document.getElementById('mode-private')
};

// State
let watchId = null;
let timerInterval = null;
let currentMode = 'business';

// Initialization
function init() {
  renderPresets();
  updateStats();
  
  // Check active trip
  const activeTrip = Store.getActiveTrip();
  if (activeTrip) {
    resumeTrip(activeTrip);
  } else {
    resetUI(); // Default state
  }

  // Network listener
  Sync.initNetworkListener();
  Sync.flushQueue();

  // Event Listeners
  els.mainBtn.addEventListener('click', handleMainAction);
  els.addPresetBtn.addEventListener('click', handleAddPreset);
  els.historyBtn.addEventListener('click', openHistory);
  els.settingsBtn.addEventListener('click', openSettings);
  
  // Listen for mode changes from HTML toggle
  window.addEventListener('mode-change', (e) => {
    currentMode = e.detail;
    if (Store.getActiveTrip()) {
      // Update running trip mode?
      // For now, lock mode during trip or update? Let's update.
      const trip = Store.getActiveTrip();
      trip.type = currentMode;
      Store.saveActiveTrip(trip);
    }
  });
}

// --- CORE ---

async function handleMainAction() {
  const isRunning = els.mainBtn.classList.contains('stop');

  if (!isRunning) {
    // START
    setBtnState('loading', 'GPS...');
    
    try {
      const pos = await Geo.getCurrentPosition();
      const address = await Geo.getAddress(pos.coords.latitude, pos.coords.longitude);
      
      const trip = {
        id: Date.now().toString(),
        startTime: Date.now(),
        startLat: pos.coords.latitude,
        startLon: pos.coords.longitude,
        startAddress: address,
        distance: 0,
        type: currentMode,
        lastLat: pos.coords.latitude,
        lastLon: pos.coords.longitude
      };

      Store.saveActiveTrip(trip);
      resumeTrip(trip);

    } catch (e) {
      console.error(e);
      alert('Locatie onbepaald. Zet GPS aan.');
      resetUI();
    }
  } else {
    // STOP
    stopTrip();
  }
}

async function stopTrip() {
  stopTracking();
  setBtnState('loading', 'AFRONDEN...');
  
  const trip = Store.getActiveTrip();
  if (!trip) return resetUI();

  try {
    const pos = await Geo.getCurrentPosition();
    trip.endTime = Date.now();
    trip.endLat = pos.coords.latitude;
    trip.endLon = pos.coords.longitude;
    trip.endAddress = await Geo.getAddress(pos.coords.latitude, pos.coords.longitude);

    // Smart Distance Check (OSRM)
    let calculatedDist = 0;
    try {
      calculatedDist = await Geo.calculateRouteDistance(
        trip.startLat, trip.startLon, 
        trip.endLat, trip.endLon
      );
    } catch (e) { console.warn('OSRM failed', e); }

    // Logic: Use OSRM if it's > 0 (it's usually more accurate than raw GPS jitter for driving)
    // Or propose the larger of the two? 
    // User specifically asked for "obv start en eind locatie? dat hij dan de google maps km's pakt"
    // So default to OSRM calculated distance.
    const proposedDist = calculatedDist > 0 ? calculatedDist : trip.distance;
    
    // Confirmation Prompt
    const finalDist = prompt(
      `Rit Voltooid.\n\nStart: ${trip.startAddress}\nEind: ${trip.endAddress}\n\nGPS: ${trip.distance.toFixed(1)} km\nSlimme Berekening: ${calculatedDist.toFixed(1)} km\n\nBevestig km:`, 
      proposedDist.toFixed(1)
    );

    if (finalDist === null) {
      resumeTrip(trip); // Cancel
      return;
    }

    trip.distance = parseFloat(finalDist.replace(',', '.'));
    
    // Save & Sync
    Sync.syncTrip(trip);
    Store.clearActiveTrip();
    Store.addToHistory(trip);
    
    updateStats();
    resetUI();
    
  } catch (e) {
    console.error(e);
    alert('Fout bij afronden.');
    resetUI(); // Fallback
  }
}

// --- TRACKING ---

function resumeTrip(trip) {
  setUIState('running');
  // Restore switch state
  window.setMode(trip.type);
  currentMode = trip.type;
  
  els.startLoc.value = trip.startAddress;
  
  // Timer
  timerInterval = setInterval(() => {
    const output = getTimerString(trip.startTime);
    els.timer.textContent = output;
  }, 1000);

  // Geo
  watchId = Geo.watchPosition((pos) => {
    const { latitude, longitude } = pos.coords;
    
    // Accumulate distance (Raw GPS)
    const active = Store.getActiveTrip();
    if (!active) return; // Safety

    // Basic filter
    const delta = Geo.calculateDistance(active.lastLat, active.lastLon, latitude, longitude);
    if (delta > 0.02) { // 20m move
       active.distance = (active.distance || 0) + delta;
       active.lastLat = latitude;
       active.lastLon = longitude;
       Store.saveActiveTrip(active);
    }
    
    els.liveDistance.textContent = active.distance.toFixed(1);
  }, () => {});
}

function stopTracking() {
  Geo.stopWatching(watchId);
  clearInterval(timerInterval);
}

// --- UI HELPERS ---

function setUIState(state) {
  // Always enable button when state settles
  els.mainBtn.disabled = false;

  if (state === 'running') {
    els.statusText.textContent = 'RIT WORDT GELOGD';
    els.timer.classList.remove('hidden');
    
    els.mainBtn.classList.remove('start');
    els.mainBtn.classList.add('stop');
    els.mainBtn.innerHTML = '<span>MOTOR STOPPEN</span>';
    
    // Hide presets during drive? Maybe.
    // els.presetsContainer.parentElement.classList.add('hidden');
  } else {
    // Idle
    els.statusText.textContent = 'KLAAR VOOR VERTREK';
    els.timer.classList.add('hidden');
    els.liveDistance.textContent = '0.0';
    
    els.mainBtn.classList.remove('stop');
    els.mainBtn.classList.add('start');
    els.mainBtn.innerHTML = '<span>MOTOR STARTEN</span>';
    
    els.startLoc.value = '';
    // els.presetsContainer.parentElement.classList.remove('hidden');
  }
}

function resetUI() {
  stopTracking();
  setUIState('idle');
  // Default to business?
  // window.setMode('business');
}

function setBtnState(state, text) {
  els.mainBtn.disabled = (state === 'loading');
  els.mainBtn.textContent = text;
}

function updateStats() {
  const settings = Store.getSettings();
  const limit = 500;
  const current = settings.privateKmYear || 0;
  
  const pct = Math.min((current / limit) * 100, 100);
  els.limitBar.style.width = `${pct}%`;
  els.limitText.textContent = `${Math.round(current)} / ${limit} km`;
  
  if (pct >= 90) els.limitBar.style.backgroundColor = 'var(--danger-color)';
  else els.limitBar.style.backgroundColor = 'var(--highlight-color)';
}

function getTimerString(startTime) {
  const diff = Date.now() - startTime;
  const secs = Math.floor((diff / 1000) % 60).toString().padStart(2, '0');
  const mins = Math.floor((diff / (1000 * 60)) % 60).toString().padStart(2, '0');
  const hrs = Math.floor((diff / (1000 * 60 * 60))).toString().padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

// --- PRESETS ---

function renderPresets() {
  const presets = Store.getPresets();
  els.presetsContainer.innerHTML = '';
  
  presets.forEach(p => {
    const btn = document.createElement('button');
    btn.className = 'btn-preset';
    btn.textContent = p.name;
    btn.onclick = () => usePreset(p);
    
    els.presetsContainer.appendChild(btn);
  });
}

async function handleAddPreset() {
  const name = prompt('Naam voor nieuwe preset (bijv. "Werk - Klant"):');
  if (!name) return;
  
  const mode = confirm('Is dit een PRIVÉ rit? (Annuleer voor Zakelijk)') ? 'private' : 'business';
  
  Store.savePreset({ name, mode });
  renderPresets();
}

function usePreset(preset) {
  // Preset = Manual Entry essentially, OR auto-start?
  // User asked for "Direct een rit loggen met vooringestelde afstanden" implies LOGGING immediately.
  const distStr = prompt(`Afstand voor "${preset.name}" (km):`, '10');
  if (!distStr) return;
  
  const dist = parseFloat(distStr.replace(',', '.'));
  
  const trip = {
    id: Date.now().toString(),
    startTime: Date.now(),
    endTime: Date.now(),
    startAddress: 'Preset Start',
    endAddress: preset.name,
    distance: dist,
    type: preset.mode
  };
  
  Sync.syncTrip(trip);
  Store.addToHistory(trip);
  updateStats();
  
  alert(`Rit "${preset.name}" (${dist} km) opgeslagen!`);
}

// --- HISTORY / SETTINGS ---

function openHistory() {
  const history = Store.getHistory();
  els.historyList.innerHTML = '';
  
  if (history.length === 0) {
    els.historyList.innerHTML = '<div style="padding:20px; text-align:center; color:gray;">Geen ritten.</div>';
  } else {
    history.forEach(trip => {
      const date = new Date(trip.startTime).toLocaleDateString();
      const div = document.createElement('div');
      div.className = 'list-item';
      div.innerHTML = `
        <div>
          <div style="font-weight:bold; color:white;">${date}</div>
          <div style="font-size:0.8rem; color:gray;">${trip.endAddress || 'Onbekend'}</div>
        </div>
        <div style="text-align:right;">
          <div style="color:${trip.type === 'private' ? 'var(--danger-color)' : 'var(--highlight-color)'}">
            ${trip.type === 'private' ? 'PRIVÉ' : 'ZAKELIJK'}
          </div>
          <div style="font-weight:bold;">${Number(trip.distance).toFixed(1)} km</div>
        </div>
      `;
      els.historyList.appendChild(div);
    });
  }
  
  els.historyModal.classList.add('visible');
}

function openSettings() {
  const settings = Store.getSettings();
  const url = prompt('Google Sheets Webhook URL:', settings.webhookUrl);
  if (url !== null) {
    settings.webhookUrl = url;
    Store.saveSettings(settings);
  }
}

// Start
init();
