import { Store } from './store.js';
import { Geo } from './geo.js';
import { Sync } from './sync.js';

// DOM Elements
const els = {
  app: document.getElementById('app'),
  statusText: document.getElementById('status-text'),
  liveDistance: document.getElementById('live-distance'),
  odometerDisplay: document.getElementById('odometer-display'),
  timer: document.getElementById('timer'),
  limitBar: document.getElementById('limit-bar'),
  limitText: document.getElementById('limit-text'),
  startLoc: document.getElementById('start-location'),
  mainBtn: document.getElementById('main-action-btn'),
  presetsContainer: document.getElementById('presets'),
  addPresetBtn: document.getElementById('add-preset-btn'),
  historyBtn: document.getElementById('history-btn'),
  settingsBtn: document.getElementById('settings-btn'),
  
  // Modals
  historyModal: document.getElementById('history-modal'),
  historyList: document.getElementById('history-list'),
  
  presetModal: document.getElementById('preset-modal'),
  presetForm: document.getElementById('preset-form'),
  
  finishModal: document.getElementById('finish-trip-modal'),
  finishDist: document.getElementById('finish-dist'),
  finishStartAddr: document.getElementById('finish-start-addr'),
  finishEndAddr: document.getElementById('finish-end-addr'),
  deviationCheck: document.getElementById('deviation-check'),
  deviationFields: document.getElementById('deviation-fields'),
  deviationKm: document.getElementById('deviation-km'),
  deviationReason: document.getElementById('deviation-reason'),
  cancelFinishBtn: document.getElementById('cancel-finish-btn'),
  confirmFinishBtn: document.getElementById('confirm-finish-btn')
};

// State
let watchId = null;
let timerInterval = null;
let currentMode = 'business';
let pendingTrip = null; // Used during finishing flow

// Initialization
async function init() {
  renderPresets();
  updateStats();
  updateOdometerUI();
  
  // Cloud Sync (Odometer)
  if (navigator.onLine) {
    Sync.fetchLastOdometer().then(odo => {
      if (odo) {
        const settings = Store.getSettings();
        // Only update if cloud is ahead (or just trust cloud?)
        // Let's trust cloud if it's different and non-zero
        if (odo > (settings.odometer || 0)) {
           settings.odometer = odo;
           Store.saveSettings(settings);
           updateOdometerUI();
        }
      }
    });
  }
  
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
  els.addPresetBtn.addEventListener('click', () => openPresetEditor(null)); // New preset
  els.historyBtn.addEventListener('click', openHistory);
  els.settingsBtn.addEventListener('click', openSettings);
  
  // Preset Modal
  els.presetForm.addEventListener('submit', handleSavePreset);
  document.getElementById('delete-preset-btn').addEventListener('click', handleDeletePreset);
  
  // Finish Modal
  els.deviationCheck.addEventListener('change', (e) => {
    e.target.checked ? els.deviationFields.classList.remove('hidden') : els.deviationFields.classList.add('hidden');
  });
  els.cancelFinishBtn.addEventListener('click', cancelFinish);
  els.confirmFinishBtn.addEventListener('click', confirmFinish);
  
  // Setup Preset Editor Mode Toggles
  window.setPresetMode = (mode) => {
    document.querySelectorAll('#preset-form .switch-opt').forEach(el => el.classList.remove('active'));
    document.getElementById(`p-mode-${mode}`).classList.add('active');
    els.presetForm.dataset.mode = mode;
  };

  // HTML Mode Toggles
  window.addEventListener('mode-change', (e) => {
    currentMode = e.detail;
    if (Store.getActiveTrip()) {
      const trip = Store.getActiveTrip();
      trip.type = currentMode;
      Store.saveActiveTrip(trip);
    }
  });

  // Global Close
  window.closeModals = () => {
    document.querySelectorAll('.modal').forEach(el => el.classList.remove('visible'));
  };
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
      const settings = Store.getSettings();
      
      const trip = {
        id: Date.now().toString(),
        startTime: Date.now(),
        startLat: pos.coords.latitude,
        startLon: pos.coords.longitude,
        startAddress: address,
        startOdometer: settings.odometer, // Use stored odometer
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
    // STOP -> Trigger Finish Flow
    stopTrip();
  }
}

async function stopTrip() {
  stopTracking(); // Stop tracking immediately
  // Do NOT disable button or wait. Immediate feedback.
  
  const trip = Store.getActiveTrip();
  if (!trip) return resetUI();

  // 1. Show Modal with current known values (or placeholders)
  pendingTrip = trip;
  populateFinishModal(trip, true); // true = isPartial/Loading
  els.finishModal.classList.add('visible');
  
  // 2. Background Fetch (Address & OSRM)
  resolveTripDetails(trip);
}

async function resolveTripDetails(trip) {
  try {
    const pos = await Geo.getCurrentPosition();
    trip.endTime = Date.now();
    trip.endLat = pos.coords.latitude;
    trip.endLon = pos.coords.longitude;
    
    // UI Update: We have end lat/lon
    // Start Address fetch
    const addrPromise = Geo.getAddress(pos.coords.latitude, pos.coords.longitude);
    
    // Smart Distance Check (OSRM)
    let distPromise = Promise.resolve(0);
    if (trip.startLat && trip.startLon) {
        distPromise = Geo.calculateRouteDistance(
            trip.startLat, trip.startLon, 
            trip.endLat, trip.endLon
        ).catch(e => { console.warn(e); return 0; });
    }

    // Wait for both
    const [endAddress, calculatedDist] = await Promise.all([addrPromise, distPromise]);
    
    trip.endAddress = endAddress;
    
    // Update Trip Distance Logic
    // Only update if OSRM gives a reasonable result (> 0), else keep GPS or User edit?
    // We update the INPUT field if the user hasn't touched it? 
    // For simplicity, let's update the underlying trip and refresh the view IF the modal is still open.
    
    if (pendingTrip === trip) {
        // Update Address UI
        els.finishEndAddr.value = endAddress;
        
        // Update Distance UI if OSRM is better
        if (calculatedDist > 0) {
            trip.distance = calculatedDist;
            els.finishDist.value = calculatedDist.toFixed(1);
        }
    }

  } catch (e) {
    console.warn("Background resolution failed", e);
    // If failed, we just stick with what we have
  }
}

function populateFinishModal(trip, isLoading = false) {
  els.finishDist.value = trip.distance.toFixed(1);
  els.finishStartAddr.value = trip.startAddress || '';
  els.finishEndAddr.value = trip.endAddress || (isLoading ? 'Locatie bepalen...' : '');
  
  // Reset deviation
  els.deviationCheck.checked = false;
  els.deviationFields.classList.add('hidden');
  els.deviationKm.value = '';
  els.deviationReason.value = '';
}

function cancelFinish() {
  els.finishModal.classList.remove('visible');
  if (pendingTrip) {
    // If we cancel finishing, resume?
    resumeTrip(pendingTrip);
  }
}

function confirmFinish() {
  if (!pendingTrip) return;

  const trip = pendingTrip;
  
  // Capture Inputs
  const distInput = parseFloat(els.finishDist.value);
  if (!isNaN(distInput)) {
      trip.distance = distInput;
  }

  trip.startAddress = els.finishStartAddr.value;
  trip.endAddress = els.finishEndAddr.value;
  
  // Deviation Logic
  let extraKm = 0;
  if (els.deviationCheck.checked) {
    extraKm = parseFloat(els.deviationKm.value) || 0;
    trip.deviationKm = extraKm;
    trip.deviationReason = els.deviationReason.value;
  }
  
  // Final Distance (Input already includes base, add deviation?)
  // Usually deviation is ON TOP of the route.
  trip.distance += extraKm;
  
  // Odometer Logic
  const settings = Store.getSettings();
  trip.startOdometer = settings.odometer || 0;
  trip.endOdometer = trip.startOdometer + trip.distance;
  
  // Update Global Odometer
  settings.odometer = trip.endOdometer;
  // Update Stats immediately
  if (trip.type === 'private') {
      settings.privateKmYear = (settings.privateKmYear || 0) + trip.distance;
  }
  
  Store.saveSettings(settings);
  
  // Save & Sync
  Sync.syncTrip(trip);
  Store.clearActiveTrip();
  Store.addToHistory(trip);
  
  updateStats(); // Refresh UI bars
  updateOdometerUI();
  resetUI();
  
  els.finishModal.classList.remove('visible');
  pendingTrip = null;
}


// --- TRACKING ---

function resumeTrip(trip) {
  setUIState('running');
  window.setMode(trip.type);
  currentMode = trip.type;
  els.startLoc.value = trip.startAddress;
  
  // Timer
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    const output = getTimerString(trip.startTime);
    els.timer.textContent = output;
  }, 1000);

  // Geo
  if (watchId) Geo.stopWatching(watchId);
  watchId = Geo.watchPosition((pos) => {
    const { latitude, longitude } = pos.coords;
    
    // Accumulate distance (Raw GPS) for display
    const active = Store.getActiveTrip();
    if (!active) return; 

    const delta = Geo.calculateDistance(active.lastLat, active.lastLon, latitude, longitude);
    if (delta > 0.02) { 
       active.distance = (active.distance || 0) + delta;
       active.lastLat = latitude;
       active.lastLon = longitude;
       Store.saveActiveTrip(active);
    }
    
    els.liveDistance.textContent = active.distance.toFixed(1);
  }, () => {});
}

function stopTracking() {
  if (watchId) Geo.stopWatching(watchId);
  if (timerInterval) clearInterval(timerInterval);
}

// --- PRESETS ---

function renderPresets() {
  const presets = Store.getPresets();
  els.presetsContainer.innerHTML = '';
  
  presets.forEach(p => {
    const container = document.createElement('div');
    container.style.position = 'relative';
    
    const btn = document.createElement('button');
    btn.className = 'btn-preset';
    btn.textContent = p.name;
    btn.onclick = () => usePreset(p);
    
    // Edit icon
    const editIcon = document.createElement('div');
    editIcon.innerHTML = '✎';
    editIcon.style.cssText = 'position:absolute; top:5px; right:5px; color:var(--text-muted); cursor:pointer; font-size:0.8rem; padding:5px;';
    editIcon.onclick = (e) => {
      e.stopPropagation();
      openPresetEditor(p);
    };
    
    container.appendChild(btn);
    container.appendChild(editIcon);
    els.presetsContainer.appendChild(container); // Using container to hold button + icon
  });
}

function openPresetEditor(preset) {
  const isNew = !preset;
  document.getElementById('preset-modal-title').textContent = isNew ? 'PRESET TOEVOEGEN' : 'PRESET BEWERKEN';
  els.presetForm.reset();
  
  if (!isNew) {
    document.getElementById('preset-id').value = preset.id;
    document.getElementById('preset-name').value = preset.name;
    document.getElementById('preset-start').value = preset.startAddress || '';
    document.getElementById('preset-end').value = preset.endAddress || '';
    window.setPresetMode(preset.mode);
  } else {
    document.getElementById('preset-id').value = '';
    window.setPresetMode('business');
  }
  
  els.presetModal.classList.add('visible');
}

function handleSavePreset(e) {
  e.preventDefault();
  const id = document.getElementById('preset-id').value;
  const name = document.getElementById('preset-name').value;
  const startAddress = document.getElementById('preset-start').value;
  const endAddress = document.getElementById('preset-end').value;
  const mode = els.presetForm.dataset.mode || 'business';
  
  const preset = {
    id: id || Date.now().toString(),
    name,
    mode,
    startAddress,
    endAddress
  };
  
  Store.savePreset(preset);
  renderPresets();
  els.presetModal.classList.remove('visible');
}

function handleDeletePreset() {
  const id = document.getElementById('preset-id').value;
  if (id) {
    if (confirm('Preset verwijderen?')) {
      Store.deletePreset(id);
      renderPresets();
      els.presetModal.classList.remove('visible');
    }
  }
}

function usePreset(preset) {
  // Use preset addresses
  // In this logic, we probably want to Start a trip with these details, 
  // OR just log it directly if it's a "fixed route"?
  // The user requirement said: "ik wil ook de start- en eind kilometerstand vastleggen... Deze moet ook slim voorgezet worden"
  // If we start a fresh trip using a preset, we use the start Address?
  // Let's assume using a preset STARTS a trip with pre-filled addresses but tracks GPS/distance normally?
  // OR is it a "Quick Log" feature? 
  // "automatisch ingevuld worden met het adres van de presets"
  
  // Let's make "Use Preset" = START TRIP with address prefilled ? 
  // Or "Log trip immediately"? 
  // Usually Presets in this context mean "Common Routes".
  // Let's Prompt for distance if it's a manual log, OR start driving.
  // Given previous logic was "Log Immediately", let's keep that but upgrade it to the new Modal flow?
  
  // Implementation: Open Finish Modal immediately with pre-filled data?
  const settings = Store.getSettings();
  
  const trip = {
    id: Date.now().toString(),
    startTime: Date.now(),
    endTime: Date.now(),
    startAddress: preset.startAddress || 'Start',
    endAddress: preset.endAddress || 'Eind',
    distance: 0, // Prompt for it
    startOdometer: settings.odometer,
    type: preset.mode,
    isPreset: true // Flag
  };
  
  pendingTrip = trip;
  populateFinishModal(trip);
  // Focus distance input/display? We need to allow editing distance in the finish modal?
  // The finish modal shows distance as TEXT. We need an input if it's a preset log!
  // Let's prompt for distance FIRST, then show modal?
  
  const distStr = prompt(`Afstand voor "${preset.name}" (km):`, '10');
  if (!distStr) return;
  trip.distance = parseFloat(distStr.replace(',', '.'));
  
  // Now show modal for confirmation/deviations
  populateFinishModal(trip);
  els.finishModal.classList.add('visible');
}


// --- UI HELPERS ---

function setUIState(state) {
  els.mainBtn.disabled = false;

  if (state === 'running') {
    els.statusText.textContent = 'RIT WORDT GELOGD';
    els.timer.classList.remove('hidden');
    els.mainBtn.classList.remove('start');
    els.mainBtn.classList.add('stop');
    els.mainBtn.innerHTML = '<span>MOTOR STOPPEN</span>';
  } else {
    els.statusText.textContent = 'KLAAR VOOR VERTREK';
    els.timer.classList.add('hidden');
    els.liveDistance.textContent = '0.0';
    els.mainBtn.classList.remove('stop');
    els.mainBtn.classList.add('start');
    els.mainBtn.innerHTML = '<span>MOTOR STARTEN</span>';
    els.startLoc.value = '';
  }
}

function resetUI() {
  stopTracking();
  setUIState('idle');
  updateOdometerUI();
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

function updateOdometerUI() {
  const settings = Store.getSettings();
  els.odometerDisplay.textContent = Math.floor(settings.odometer || 0).toString().padStart(6, '0');
}

function getTimerString(startTime) {
  const diff = Date.now() - startTime;
  const secs = Math.floor((diff / 1000) % 60).toString().padStart(2, '0');
  const mins = Math.floor((diff / (1000 * 60)) % 60).toString().padStart(2, '0');
  const hrs = Math.floor((diff / (1000 * 60 * 60))).toString().padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

function openHistory() {
    const history = Store.getHistory();
    els.historyList.innerHTML = '';
    
    if (history.length === 0) {
      els.historyList.innerHTML = '<div style="padding:20px; text-align:center; color:gray;">Geen ritten.</div>';
    } else {
      history.forEach(trip => {
        const date = new Date(trip.startTime).toLocaleDateString();
        // Show deviation icon/text if present
        const devInfo = trip.deviationKm ? `<br><small style="color:orange;">⚠ +${trip.deviationKm}km (${trip.deviationReason})</small>` : '';
        
        const div = document.createElement('div');
        div.className = 'list-item';
        div.innerHTML = `
          <div>
            <div style="font-weight:bold; color:white;">${date}</div>
            <div style="font-size:0.8rem; color:gray;">${trip.startAddress || '?'} ➝ ${trip.endAddress || '?'}</div>
            ${devInfo}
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
  
  // Simple prompt chain for now (could be a modal later)
  const code = prompt('Huidige Kilometerstand (Odometer):', settings.odometer);
  if (code !== null) {
      settings.odometer = parseInt(code);
      Store.saveSettings(settings);
      updateOdometerUI();
  }
  
  // URL?
  // const url = prompt('Google Sheets Webhook URL:', settings.webhookUrl);
  // if (url !== null) {
  //   settings.webhookUrl = url;
  //   Store.saveSettings(settings);
  // }
}

// Start
init();
