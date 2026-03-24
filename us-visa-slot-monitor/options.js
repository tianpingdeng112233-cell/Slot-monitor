/**
 * options.js
 * Handles the options/settings page UI.
 * Communicates with background via browser.runtime.sendMessage.
 */

'use strict';

// ---- DOM refs ----
const el = {
  pollInterval:       document.getElementById('pollInterval'),
  matchModeRadios:    document.querySelectorAll('input[name="matchMode"]'),
  beforeOrEqualDate:  document.getElementById('beforeOrEqualDate'),
  rangeStart:         document.getElementById('rangeStart'),
  rangeEnd:           document.getElementById('rangeEnd'),
  whitelistDates:     document.getElementById('whitelistDates'),
  enableAutoLogin:    document.getElementById('enableAutoLogin'),
  loginEmail:         document.getElementById('loginEmail'),
  loginPassword:      document.getElementById('loginPassword'),
  autoLoginFields:    document.getElementById('autoLoginFields'),
  telegramBotToken:   document.getElementById('telegramBotToken'),
  telegramChatId:     document.getElementById('telegramChatId'),
  enableErrorAlerts:  document.getElementById('enableErrorAlerts'),
  enableStartMessage: document.getElementById('enableStartMessage'),
  btnTestTelegram:    document.getElementById('btnTestTelegram'),
  telegramTestResult: document.getElementById('telegramTestResult'),
  btnClearHistory:    document.getElementById('btnClearHistory'),
  btnClearLogs:       document.getElementById('btnClearLogs'),
  btnViewLogs:        document.getElementById('btnViewLogs'),
  btnSave:            document.getElementById('btnSave'),
  saveResult:         document.getElementById('saveResult'),
  flashMsg:           document.getElementById('flashMsg'),
  modePanels: {
    before_or_equal: document.getElementById('modeBeforeOrEqual'),
    range:           document.getElementById('modeRange'),
    whitelist:       document.getElementById('modeWhitelist'),
  },
};

// ---- Init ----
async function init() {
  // Set logs URL
  el.btnViewLogs.href = _browser.runtime.getURL('logs.html');

  // Load saved config
  const config = await sendMsg({ type: 'GET_CONFIG' });
  populateForm(config);

  // Wire mode switching
  el.matchModeRadios.forEach(radio => {
    radio.addEventListener('change', updateModePanels);
  });

  // Toggle auto-login credential fields visibility
  el.enableAutoLogin.addEventListener('change', updateAutoLoginFields);
  updateAutoLoginFields();

  // Save
  el.btnSave.addEventListener('click', onSave);

  // Telegram test
  el.btnTestTelegram.addEventListener('click', onTestTelegram);

  // Clear history
  el.btnClearHistory.addEventListener('click', async () => {
    if (!confirm('Clear notification history? Previously seen slots will be re-notified.')) return;
    await sendMsg({ type: 'CLEAR_NOTIFIED_SLOTS' });
    showFlash('Notification history cleared.', 'success');
  });

  // Clear logs
  el.btnClearLogs.addEventListener('click', async () => {
    if (!confirm('Clear all logs?')) return;
    await sendMsg({ type: 'CLEAR_LOGS' });
    showFlash('Logs cleared.', 'success');
  });
}

// ---- Populate form from config ----
function populateForm(config) {
  el.pollInterval.value = config.pollIntervalMinutes || 30;

  // Match mode radio
  const mode = config.matchMode || 'before_or_equal';
  el.matchModeRadios.forEach(r => { r.checked = r.value === mode; });

  el.beforeOrEqualDate.value = config.beforeOrEqualDate || '';
  el.rangeStart.value        = config.rangeStart || '';
  el.rangeEnd.value          = config.rangeEnd || '';
  el.whitelistDates.value    = (config.whitelistDates || []).join('\n');

  el.enableAutoLogin.checked  = !!config.enableAutoLogin;
  el.loginEmail.value         = config.loginEmail    || '';
  el.loginPassword.value      = config.loginPassword || '';

  el.telegramBotToken.value   = config.telegramBotToken || '';
  el.telegramChatId.value     = config.telegramChatId || '';
  el.enableErrorAlerts.checked  = config.enableErrorAlerts !== false;
  el.enableStartMessage.checked = !!config.enableStartMessage;

  updateModePanels();
  updateAutoLoginFields();
}

// ---- Show/hide auto-login credential fields ----
function updateAutoLoginFields() {
  el.autoLoginFields.classList.toggle('hidden', !el.enableAutoLogin.checked);
}

// ---- Show/hide mode-specific panels ----
function updateModePanels() {
  const selected = getSelectedMode();
  Object.entries(el.modePanels).forEach(([mode, panel]) => {
    panel.classList.toggle('hidden', mode !== selected);
  });
}

function getSelectedMode() {
  for (const r of el.matchModeRadios) {
    if (r.checked) return r.value;
  }
  return 'before_or_equal';
}

// ---- Save handler ----
async function onSave() {
  el.btnSave.disabled = true;
  clearResult(el.saveResult);

  try {
    const config = collectConfig();
    const errors = validateConfig(config);

    if (errors.length > 0) {
      showFlash('Validation errors:\n' + errors.join('\n'), 'error');
      return;
    }

    // Preserve isMonitoring flag from current config
    const current = await sendMsg({ type: 'GET_CONFIG' });
    config.isMonitoring = current.isMonitoring;

    const result = await sendMsg({ type: 'SAVE_CONFIG', config });
    if (result && result.ok) {
      showFlash('Settings saved successfully.', 'success');
      setResult(el.saveResult, '✓ Saved', 'ok');
    } else {
      showFlash('Failed to save: ' + (result && result.error || 'Unknown error'), 'error');
    }
  } catch (e) {
    showFlash('Error saving settings: ' + e.message, 'error');
  } finally {
    el.btnSave.disabled = false;
  }
}

// ---- Collect form values into config object ----
function collectConfig() {
  const whitelistRaw = el.whitelistDates.value.trim();
  const whitelistDates = whitelistRaw
    ? whitelistRaw.split(/[\n,]+/).map(d => d.trim()).filter(Boolean)
    : [];

  return {
    pollIntervalMinutes: Math.max(1, parseInt(el.pollInterval.value, 10) || 30),
    matchMode:           getSelectedMode(),
    beforeOrEqualDate:   el.beforeOrEqualDate.value.trim(),
    rangeStart:          el.rangeStart.value.trim(),
    rangeEnd:            el.rangeEnd.value.trim(),
    whitelistDates,
    enableAutoLogin:     el.enableAutoLogin.checked,
    loginEmail:          el.loginEmail.value.trim(),
    loginPassword:       el.loginPassword.value,  // don't trim passwords
    telegramBotToken:    el.telegramBotToken.value.trim(),
    telegramChatId:      el.telegramChatId.value.trim(),
    enableErrorAlerts:   el.enableErrorAlerts.checked,
    enableStartMessage:  el.enableStartMessage.checked,
  };
}

// ---- Basic client-side validation ----
function validateConfig(config) {
  const errors = [];
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;

  if (!config.pollIntervalMinutes || config.pollIntervalMinutes < 1) {
    errors.push('Poll interval must be at least 1 minute.');
  }

  if (config.enableAutoLogin) {
    if (!config.loginEmail || !config.loginEmail.includes('@')) {
      errors.push('Auto-Login: please enter a valid email address.');
    }
    if (!config.loginPassword) {
      errors.push('Auto-Login: please enter your password.');
    }
  }

  switch (config.matchMode) {
    case 'before_or_equal':
      if (!config.beforeOrEqualDate || !dateRe.test(config.beforeOrEqualDate)) {
        errors.push('Please enter a valid date (YYYY-MM-DD) for "before or equal".');
      }
      break;
    case 'range':
      if (!config.rangeStart || !dateRe.test(config.rangeStart)) {
        errors.push('Please enter a valid range start date (YYYY-MM-DD).');
      }
      if (!config.rangeEnd || !dateRe.test(config.rangeEnd)) {
        errors.push('Please enter a valid range end date (YYYY-MM-DD).');
      }
      if (config.rangeStart && config.rangeEnd && config.rangeStart > config.rangeEnd) {
        errors.push('Range start must be on or before range end.');
      }
      break;
    case 'whitelist':
      if (!config.whitelistDates.length) {
        errors.push('Please enter at least one date in the whitelist.');
      }
      config.whitelistDates.forEach(d => {
        if (!dateRe.test(d)) errors.push(`Invalid date in whitelist: "${d}"`);
      });
      break;
  }

  return errors;
}

// ---- Telegram test ----
async function onTestTelegram() {
  el.btnTestTelegram.disabled = true;
  setResult(el.telegramTestResult, 'Sending...', '');

  // Save current token/chatId first
  const config = collectConfig();
  await sendMsg({ type: 'SAVE_CONFIG', config: Object.assign({}, config, {
    isMonitoring: (await sendMsg({ type: 'GET_CONFIG' })).isMonitoring,
  })});

  try {
    const result = await sendMsg({ type: 'SEND_TELEGRAM_TEST' });
    if (result && result.ok) {
      setResult(el.telegramTestResult, '✓ Message sent!', 'ok');
    } else {
      setResult(el.telegramTestResult, '✗ ' + (result && result.error || 'Failed'), 'err');
    }
  } catch (e) {
    setResult(el.telegramTestResult, '✗ ' + e.message, 'err');
  } finally {
    el.btnTestTelegram.disabled = false;
  }
}

// ---- UI helpers ----
function showFlash(message, type) {
  el.flashMsg.textContent = message;
  el.flashMsg.className = `flash ${type}`;
  el.flashMsg.classList.remove('hidden');
  el.flashMsg.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  setTimeout(() => { el.flashMsg.classList.add('hidden'); }, 6000);
}

function setResult(el, text, type) {
  el.textContent = text;
  el.className = 'inline-result' + (type ? ' ' + type : '');
}

function clearResult(el) {
  el.textContent = '';
  el.className = 'inline-result';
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
