/**
 * logs.js
 * Handles the logs page — fetches and renders log entries from background.
 */

'use strict';

let allLogs = [];

const el = {
  logContainer: document.getElementById('logContainer'),
  logStats:     document.getElementById('logStats'),
  filterLevel:  document.getElementById('filterLevel'),
  btnRefresh:   document.getElementById('btnRefresh'),
  btnClear:     document.getElementById('btnClear'),
};

// ---- Init ----
async function init() {
  await loadLogs();

  el.filterLevel.addEventListener('change', renderLogs);
  el.btnRefresh.addEventListener('click', loadLogs);
  el.btnClear.addEventListener('click', async () => {
    if (!confirm('Clear all logs?')) return;
    await sendMsg({ type: 'CLEAR_LOGS' });
    await loadLogs();
  });

  // Auto-refresh every 15 seconds
  setInterval(loadLogs, 15000);
}

// ---- Load logs from background ----
async function loadLogs() {
  try {
    const result = await sendMsg({ type: 'GET_LOGS' });
    allLogs = (result && result.logs) || [];
    renderLogs();
  } catch (e) {
    el.logContainer.innerHTML = `<div class="muted center">Error loading logs: ${e.message}</div>`;
  }
}

// ---- Render ----
function renderLogs() {
  const filterVal = el.filterLevel.value;

  let filtered = allLogs;
  if (filterVal === 'error') {
    filtered = allLogs.filter(l => l.level === 'error');
  } else if (filterVal === 'warning') {
    filtered = allLogs.filter(l => l.level === 'error' || l.level === 'warning');
  }

  const counts = { info: 0, warning: 0, error: 0 };
  allLogs.forEach(l => { if (counts[l.level] !== undefined) counts[l.level]++; });

  el.logStats.textContent =
    `Total: ${allLogs.length} entries — ` +
    `Info: ${counts.info}  Warning: ${counts.warning}  Error: ${counts.error}` +
    (filtered.length !== allLogs.length ? `  (showing ${filtered.length} filtered)` : '');

  if (filtered.length === 0) {
    el.logContainer.innerHTML = '<div class="muted center">No log entries found.</div>';
    return;
  }

  el.logContainer.innerHTML = filtered.map(entry => renderEntry(entry)).join('');
}

function renderEntry(entry) {
  const ts = formatTs(entry.timestamp);
  const level = entry.level || 'info';
  const message = escapeHtml(entry.message || '');

  let dataHtml = '';
  if (entry.data !== null && entry.data !== undefined) {
    let dataStr;
    try {
      dataStr = typeof entry.data === 'string' ? entry.data : JSON.stringify(entry.data, null, 2);
    } catch {
      dataStr = String(entry.data);
    }
    if (dataStr) {
      dataHtml = `<div class="log-data">${escapeHtml(dataStr)}</div>`;
    }
  }

  return `
    <div class="log-entry level-${level}">
      <div class="log-ts">${ts}</div>
      <div class="log-level ${level}">${level}</div>
      <div class="log-body">
        <div class="log-message">${message}</div>
        ${dataHtml}
      </div>
    </div>
  `;
}

// ---- Helpers ----
function formatTs(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleTimeString('en-GB', { hour12: false }) +
    ' ' + d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

// ---- Start ----
document.addEventListener('DOMContentLoaded', init);
