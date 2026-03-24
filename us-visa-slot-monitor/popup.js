/**
 * popup.js
 * Handles the popup UI — shows monitoring status and provides controls.
 * Communicates with background.js via browser.runtime.sendMessage.
 */

'use strict';

// ---- DOM refs ----
const el = {
  statusBadge:    document.getElementById('statusBadge'),
  sessionStatus:  document.getElementById('sessionStatus'),
  apptPage:       document.getElementById('apptPage'),
  scheduleId:     document.getElementById('scheduleId'),
  lastCheck:      document.getElementById('lastCheck'),
  nextCheck:      document.getElementById('nextCheck'),
  telegramStatus: document.getElementById('telegramStatus'),
  errorBox:       document.getElementById('errorBox'),
  availableDates: document.getElementById('availableDates'),
  availableCount: document.getElementById('availableCount'),
  matchedSlots:   document.getElementById('matchedSlots'),
  matchedCount:   document.getElementById('matchedCount'),
  btnToggle:      document.getElementById('btnToggle'),
  btnCheckNow:    document.getElementById('btnCheckNow'),
  btnOptions:     document.getElementById('btnOptions'),
  btnLogs:        document.getElementById('btnLogs'),
};

// ---- Initialization ----
async function init() {
  await refresh();

  // Auto-refresh every 10 seconds
  setInterval(refresh, 10000);

  // Listen for state-change pushes from background
  _browser.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'STATE_UPDATED') refresh();
  });

  el.btnToggle.addEventListener('click', onToggleMonitoring);
  el.btnCheckNow.addEventListener('click', onCheckNow);
  el.btnOptions.addEventListener('click', () => _browser.runtime.openOptionsPage());
  el.btnLogs.addEventListener('click', () => {
    _browser.tabs.create({ url: _browser.runtime.getURL('logs.html') });
  });
}

// ---- Data refresh ----
async function refresh() {
  try {
    const [state, config] = await Promise.all([
      sendMsg({ type: 'GET_STATE' }),
      sendMsg({ type: 'GET_CONFIG' }),
    ]);
    renderState(state, config);
  } catch (e) {
    console.error('Popup refresh failed:', e);
  }
}

// ---- Rendering ----
function renderState(state, config) {
  const status = state.status || 'paused';

  // Badge
  el.statusBadge.textContent = capitalize(status);
  el.statusBadge.className = `badge badge-${status}`;

  // Toggle button
  const isRunning = status === 'running';
  el.btnToggle.textContent = isRunning ? 'Stop Monitoring' : 'Start Monitoring';
  el.btnToggle.className = `btn btn-primary${isRunning ? ' stop' : ''}`;

  // Session card
  if (state.sessionOk === true) {
    setCard(el.sessionStatus, '✓ Logged in', 'ok');
  } else if (state.sessionOk === false) {
    setCard(el.sessionStatus, '✗ Expired', 'err');
  } else {
    setCard(el.sessionStatus, '— Unknown', 'muted');
  }

  // Appointment page card
  if (state.appointmentTabFound) {
    setCard(el.apptPage, '✓ Open', 'ok');
  } else {
    setCard(el.apptPage, '✗ Not found', 'warn');
  }

  // Schedule ID
  el.scheduleId.textContent = state.scheduleId || '—';
  el.scheduleId.className = 'sc-value mono' + (state.scheduleId ? '' : ' muted');

  // Timestamps
  el.lastCheck.textContent = formatTs(state.lastCheckTime);
  el.lastCheck.className = 'sc-value mono' + (state.lastCheckTime ? '' : ' muted');
  el.nextCheck.textContent = isRunning ? formatTs(state.nextCheckTime) : '—';
  el.nextCheck.className = 'sc-value mono' + (isRunning ? '' : ' muted');

  // Telegram card
  if (config.telegramBotToken && config.telegramChatId) {
    setCard(el.telegramStatus, '✓ Configured', 'ok');
  } else {
    setCard(el.telegramStatus, '✗ Not set', 'warn');
  }

  // Error box
  if (state.lastError) {
    el.errorBox.textContent = '⚠ ' + state.lastError;
    el.errorBox.classList.remove('hidden');
  } else {
    el.errorBox.classList.add('hidden');
  }

  // Available dates
  const available = state.lastAvailableDates || [];
  const matched   = state.lastMatchedSlots   || [];
  const matchedSet = new Set(matched);

  el.availableCount.textContent = available.length;

  if (available.length === 0) {
    el.availableDates.innerHTML = '<span class="muted-text">No dates found yet</span>';
  } else {
    el.availableDates.innerHTML = available.map(d => {
      const cls = matchedSet.has(d) ? 'date-chip matched' : 'date-chip';
      return `<span class="${cls}">${d}</span>`;
    }).join('');
  }

  // Matched slots
  el.matchedCount.textContent = matched.length;
  el.matchedCount.className = 'section-count' + (matched.length > 0 ? ' matched' : '');

  if (matched.length === 0) {
    el.matchedSlots.innerHTML = '<span class="muted-text">No matches</span>';
  } else {
    el.matchedSlots.innerHTML = matched.map(d =>
      `<span class="date-chip matched">🎯 ${d}</span>`
    ).join('');
  }
}

// ---- Button handlers ----
async function onToggleMonitoring() {
  el.btnToggle.disabled = true;
  try {
    const state = await sendMsg({ type: 'GET_STATE' });
    const isRunning = state.status === 'running';
    await sendMsg({ type: isRunning ? 'STOP_MONITORING' : 'START_MONITORING' });
    await refresh();
  } catch (e) {
    alert('Error: ' + e.message);
  } finally {
    el.btnToggle.disabled = false;
  }
}

async function onCheckNow() {
  el.btnCheckNow.disabled = true;
  el.btnCheckNow.textContent = 'Checking...';
  try {
    await sendMsg({ type: 'RUN_CHECK_NOW' });
    await sleep(3500); // Give background time to complete
    await refresh();
  } catch (e) {
    alert('Error: ' + e.message);
  } finally {
    el.btnCheckNow.disabled = false;
    el.btnCheckNow.textContent = 'Check Now';
  }
}

// ---- Helpers ----
function setCard(element, text, stateClass) {
  element.textContent = text;
  // sc-value is the base; append colour state class
  element.className = 'sc-value ' + (stateClass || 'muted');
}

function sendMsg(msg) {
  return new Promise((resolve, reject) => {
    _browser.runtime.sendMessage(msg, (response) => {
      if (_browser.runtime.lastError) {
        reject(new Error(_browser.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

function capitalize(str) {
  return str ? str[0].toUpperCase() + str.slice(1) : str;
}

function formatTs(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' });
  return `${time}  ${date}`;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

document.addEventListener('DOMContentLoaded', init);
