/**
 * background.js
 * Main orchestration script for the US Visa London Slot Monitor.
 *
 * Responsibilities:
 * - Manage browser.alarms for periodic checks
 * - Execute the full monitoring cycle
 * - Handle messages from popup and options pages
 * - Maintain runtime state
 *
 * All lib/*.js scripts are loaded before this file (see manifest.json),
 * so Utils, Storage, Logger, Api, Matcher, Telegram are all available globally.
 */

'use strict';

const ALARM_NAME = 'us-visa-monitor-check';

// ============================================================
// Monitoring lifecycle
// ============================================================

/**
 * Start monitoring. Creates a repeating alarm.
 * @param {boolean} sendStartMsg - Whether to send Telegram start notification
 */
async function startMonitoring(sendStartMsg = true) {
  const config = await Storage.getConfig();

  // Clear any existing alarm first
  await Utils.browser.alarms.clear(ALARM_NAME);

  // First check fires after 0.5 min (gives time for tab to be found),
  // then repeats at the configured interval.
  Utils.browser.alarms.create(ALARM_NAME, {
    delayInMinutes: 0.5,
    periodInMinutes: Math.max(1, config.pollIntervalMinutes),
  });

  await Storage.setConfig(Object.assign({}, config, { isMonitoring: true }));
  await Storage.updateState({
    status: 'running',
    lastError: null,
    nextCheckTime: Date.now() + 0.5 * 60 * 1000,
  });

  await Logger.info('Monitoring started', {
    interval: config.pollIntervalMinutes,
    mode: config.matchMode,
  });

  // Optional Telegram start message
  if (sendStartMsg && config.enableStartMessage && config.telegramBotToken && config.telegramChatId) {
    try {
      await Telegram.sendMessage(
        config.telegramBotToken,
        config.telegramChatId,
        Telegram.buildStartMessage(config.pollIntervalMinutes)
      );
    } catch (e) {
      await Logger.warning('Failed to send Telegram start message', e.message);
    }
  }

  // Notify any open popups
  broadcastToPopups({ type: 'STATE_UPDATED' });
  pushToNextJs();
}

/**
 * Stop monitoring. Clears the alarm.
 */
async function stopMonitoring() {
  await Utils.browser.alarms.clear(ALARM_NAME);

  const config = await Storage.getConfig();
  await Storage.setConfig(Object.assign({}, config, { isMonitoring: false }));
  await Storage.updateState({ status: 'paused', nextCheckTime: null });

  await Logger.info('Monitoring stopped');
  broadcastToPopups({ type: 'STATE_UPDATED' });
  pushToNextJs();
}

// ============================================================
// Core check cycle
// ============================================================

/**
 * Run a single monitoring cycle. Called on each alarm tick.
 */
async function runCheck() {
  const config = await Storage.getConfig();
  const checkStart = Date.now();

  await Logger.info('=== Check cycle started ===');

  try {
    // --- Step 1: Find the appointment tab ---
    const tabInfo = await findAppointmentTab();

    if (!tabInfo) {
      const msg = 'Appointment page not open — please navigate to the appointment page and keep it open.';
      await Storage.updateState({
        appointmentTabFound: false,
        sessionOk: null,
        lastError: msg,
        lastCheckTime: checkStart,
        nextCheckTime: checkStart + config.pollIntervalMinutes * 60 * 1000,
      });
      await Logger.warning('No appointment tab found');
      broadcastToPopups({ type: 'STATE_UPDATED' });
      return;
    }

    const { tab, scheduleId } = tabInfo;
    await Storage.updateState({
      appointmentTabFound: true,
      scheduleId,
    });

    await Logger.info('Found appointment tab', { scheduleId, tabId: tab.id, url: tab.url });

    // --- Step 2: Fetch available dates ---
    let dates;
    try {
      dates = await Api.getAvailableDates(scheduleId, tab.id);
      await Storage.updateState({ sessionOk: true });
    } catch (e) {
      const isAuthErr = e.status === 401 || e.status === 403 || e.status === 419;
      await Logger.error('Dates fetch failed', { message: e.message, status: e.status });

      // ── Auto-login path ────────────────────────────────────────────
      if (isAuthErr && config.enableAutoLogin && config.loginEmail && config.loginPassword) {
        await Storage.updateState({
          sessionOk: false,
          status: 'running',
          lastError: 'Session expired — auto-login in progress...',
          lastCheckTime: checkStart,
        });
        broadcastToPopups({ type: 'STATE_UPDATED' });

        const loginResult = await AutoLogin.attemptAutoLogin(
          tab.id,
          scheduleId,
          { email: config.loginEmail, password: config.loginPassword }
        );

        if (loginResult.ok) {
          await Logger.info('Auto-login succeeded — scheduling immediate re-check');
          await Storage.updateState({ sessionOk: true, lastError: null });
          // Re-create the alarm so the next check fires in ~20 s
          await Utils.browser.alarms.clear(ALARM_NAME);
          Utils.browser.alarms.create(ALARM_NAME, {
            delayInMinutes: 0.35,
            periodInMinutes: Math.max(1, config.pollIntervalMinutes),
          });
        } else {
          const errMsg = `Auto-login failed: ${loginResult.error} — please log in manually.`;
          await Storage.updateState({
            sessionOk: false,
            status: 'error',
            lastError: errMsg,
            lastCheckTime: checkStart,
            nextCheckTime: checkStart + config.pollIntervalMinutes * 60 * 1000,
          });
          if (config.enableErrorAlerts && config.telegramBotToken && config.telegramChatId) {
            try {
              await Telegram.sendMessage(
                config.telegramBotToken, config.telegramChatId,
                Telegram.buildErrorMessage(errMsg)
              );
            } catch {}
          }
        }

        broadcastToPopups({ type: 'STATE_UPDATED' });
        return;
      }

      // ── Manual intervention required ───────────────────────────────
      const errorMsg = isAuthErr
        ? 'Session expired — please press F5 on the appointment page, or enable Auto-Login in Settings.'
        : `Failed to fetch dates: ${e.message}`;

      await Storage.updateState({
        sessionOk: false,
        status: isAuthErr ? 'error' : 'running',
        lastError: errorMsg,
        lastCheckTime: checkStart,
        nextCheckTime: checkStart + config.pollIntervalMinutes * 60 * 1000,
      });

      if (config.enableErrorAlerts && config.telegramBotToken && config.telegramChatId) {
        try {
          await Telegram.sendMessage(
            config.telegramBotToken,
            config.telegramChatId,
            Telegram.buildErrorMessage(errorMsg)
          );
        } catch (tgErr) {
          await Logger.warning('Failed to send Telegram error alert', tgErr.message);
        }
      }

      broadcastToPopups({ type: 'STATE_UPDATED' });
      return;
    }

    // Validate response shape
    if (!Array.isArray(dates)) {
      const msg = `Unexpected dates API response format: ${JSON.stringify(dates).substring(0, 100)}`;
      await Storage.updateState({
        status: 'error',
        lastError: msg,
        lastCheckTime: checkStart,
        nextCheckTime: checkStart + config.pollIntervalMinutes * 60 * 1000,
      });
      await Logger.error('Unexpected dates format', { dates });
      broadcastToPopups({ type: 'STATE_UPDATED' });
      return;
    }

    const allAvailable = dates.filter(d => d && d.date).map(d => d.date);
    await Storage.updateState({ lastAvailableDates: allAvailable });
    await Logger.info(`API returned ${dates.length} dates, ${allAvailable.length} with dates`, {
      sample: allAvailable.slice(0, 5),
    });

    // --- Step 3: Apply matching rules ---
    const matchedDates = Matcher.match(dates, config);
    await Logger.info(`Matcher found ${matchedDates.length} matching date(s)`, { matchedDates });

    const newSlots = [];

    // --- Step 4: Fetch times for each matched date ---
    for (const date of matchedDates) {
      let times = [];

      try {
        const timesData = await Api.getAvailableTimes(scheduleId, date, tab.id);

        // Handle different possible response shapes
        if (timesData && Array.isArray(timesData.available_times)) {
          times = timesData.available_times;
        } else if (timesData && Array.isArray(timesData.business_times)) {
          times = timesData.business_times;
        } else if (Array.isArray(timesData)) {
          times = timesData;
        }

        await Logger.info(`Times for ${date}`, { times });
      } catch (e) {
        await Logger.warning(`Could not fetch times for ${date}`, e.message);
        // Proceed with empty times — we still want to notify about the date
      }

      // --- Step 5: Deduplication ---
      const key = Utils.slotKey(date, times);
      const alreadyNotified = await Storage.isSlotNotified(key);

      if (!alreadyNotified) {
        newSlots.push({ date, times, key });
        await Logger.info(`New slot detected: ${date}`, { times });
      } else {
        await Logger.info(`Slot already notified (dedup skip): ${date}`);
      }
    }

    await Storage.updateState({ lastMatchedSlots: matchedDates });

    // --- Step 6: Send notifications for new slots ---
    for (const slot of newSlots) {
      // Browser notification (best-effort)
      try {
        Utils.browser.notifications.create(`slot-${slot.date}-${Date.now()}`, {
          type: 'basic',
          title: '🎯 US Visa Slot Available — London',
          message: `${slot.date}${slot.times.length > 0 ? ' — ' + slot.times.slice(0, 3).join(', ') : ''}`,
          priority: 2,
        });
      } catch (notifErr) {
        await Logger.warning('Browser notification failed', notifErr.message);
      }

      // Telegram notification
      if (config.telegramBotToken && config.telegramChatId) {
        try {
          const msg = Telegram.buildSlotMessage(slot.date, slot.times);
          await Telegram.sendMessage(config.telegramBotToken, config.telegramChatId, msg);
          await Storage.markSlotNotified(slot.key);
          await Logger.info(`Telegram notification sent for ${slot.date}`);
        } catch (tgErr) {
          await Logger.error(`Telegram send failed for ${slot.date}`, tgErr.message);
          // Mark as notified anyway if we got a browser notif at least
          await Storage.markSlotNotified(slot.key);
        }
      } else {
        // No Telegram configured — still mark as notified to avoid repeated browser notifs
        await Storage.markSlotNotified(slot.key);
        await Logger.info(`No Telegram configured — browser notification only for ${slot.date}`);
      }
    }

    // --- Step 7: Update final state ---
    const nextCheckTime = checkStart + config.pollIntervalMinutes * 60 * 1000;
    await Storage.updateState({
      status: 'running',
      lastError: null,
      lastCheckTime: checkStart,
      nextCheckTime,
    });

    await Logger.info('=== Check cycle complete ===', {
      matched: matchedDates.length,
      newSlots: newSlots.length,
      duration: `${Date.now() - checkStart}ms`,
    });
  } catch (e) {
    await Logger.error('Unexpected error in check cycle', { message: e.message, stack: e.stack });
    const config2 = await Storage.getConfig();
    await Storage.updateState({
      status: 'error',
      lastError: `Unexpected error: ${e.message}`,
      lastCheckTime: checkStart,
      nextCheckTime: checkStart + config2.pollIntervalMinutes * 60 * 1000,
    });
  }

  broadcastToPopups({ type: 'STATE_UPDATED' });
  pushToNextJs();
}

// ============================================================
// Tab discovery
// ============================================================

/**
 * Find a browser tab that is on the appointment page.
 * @returns {{ tab, scheduleId } | null}
 */
async function findAppointmentTab() {
  let tabs;
  try {
    tabs = await Utils.browser.tabs.query({
      url: 'https://ais.usvisa-info.com/en-gb/niv/schedule/*/appointment*',
    });
  } catch (e) {
    await Logger.warning('tabs.query failed', e.message);
    return null;
  }

  if (!tabs || tabs.length === 0) {
    return null;
  }

  // Try each matching tab; prefer the first one that has a valid schedule ID
  for (const tab of tabs) {
    const scheduleId = Utils.parseScheduleId(tab.url);
    if (scheduleId) {
      return { tab, scheduleId };
    }
  }

  return null;
}

// ============================================================
// Alarm listener
// ============================================================

Utils.browser.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_NAME) {
    await runCheck();
  }
});

// ============================================================
// Message handler (popup / options communication)
// ============================================================

Utils.browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Handle messages from content scripts too
  if (message.type === 'APPOINTMENT_PAGE_LOADED') {
    // Content script reports that it's active — no action needed, but good for logging
    Logger.info('Appointment page loaded in tab', { url: message.url, tabId: sender.tab && sender.tab.id });
    return; // No response needed
  }

  // All other messages: handle async and send response
  handleMessage(message, sender)
    .then(sendResponse)
    .catch(e => sendResponse({ error: e.message }));

  return true; // Keep message channel open for async response
});

async function handleMessage(message) {
  switch (message.type) {
    case 'START_MONITORING':
      await startMonitoring(true);
      return { ok: true };

    case 'STOP_MONITORING':
      await stopMonitoring();
      return { ok: true };

    case 'RUN_CHECK_NOW':
      // Fire-and-forget; don't block the message response
      runCheck();
      return { ok: true };

    case 'GET_STATE':
      return await Storage.getState();

    case 'GET_CONFIG':
      return await Storage.getConfig();

    case 'SAVE_CONFIG': {
      const newConfig = message.config;
      await Storage.setConfig(newConfig);

      // If currently monitoring, update the alarm interval
      if (newConfig.isMonitoring) {
        await Utils.browser.alarms.clear(ALARM_NAME);
        Utils.browser.alarms.create(ALARM_NAME, {
          delayInMinutes: Math.max(1, newConfig.pollIntervalMinutes),
          periodInMinutes: Math.max(1, newConfig.pollIntervalMinutes),
        });
        await Storage.updateState({
          nextCheckTime: Date.now() + newConfig.pollIntervalMinutes * 60 * 1000,
        });
      }
      return { ok: true };
    }

    case 'CLEAR_NOTIFIED_SLOTS':
      await Storage.clearNotifiedSlots();
      await Logger.info('Notified slots history cleared');
      return { ok: true };

    case 'CLEAR_LOGS':
      await Storage.clearLogs();
      return { ok: true };

    case 'GET_LOGS':
      return { logs: await Storage.getLogs() };

    case 'SEND_TELEGRAM_TEST': {
      const config = await Storage.getConfig();
      try {
        await Telegram.sendTest(config.telegramBotToken, config.telegramChatId);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }

    default:
      return { error: `Unknown message type: ${message.type}` };
  }
}

// ============================================================
// Broadcast helpers
// ============================================================

/**
 * Broadcast a message to all extension pages (popup, options, logs).
 * Silently ignores errors (pages may be closed).
 */
function broadcastToPopups(message) {
  Utils.browser.runtime.sendMessage(message).catch(() => {});
}

// ============================================================
// Next.js dashboard bridge
// ============================================================

/**
 * Push current state + recent logs to the local Next.js app (http://localhost:3000).
 * Silently ignores errors — the app may not be running.
 */
async function pushToNextJs() {
  try {
    const [state, config, logs] = await Promise.all([
      Storage.getState(),
      Storage.getConfig(),
      Storage.getLogs(),
    ]);
    // Strip sensitive credentials before sending
    const safeConfig = Object.assign({}, config, {
      loginEmail: config.loginEmail ? '••••' : '',
      loginPassword: '',
      telegramBotToken: config.telegramBotToken ? '••••' : '',
    });
    await fetch('http://localhost:3001/api/monitor-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state, config: safeConfig, logs: logs.slice(0, 50) }),
    });
  } catch {
    // Next.js app not running — ignore silently
  }
}

// ============================================================
// Initialization
// ============================================================

async function init() {
  await Logger.info('Background script initializing...');

  const config = await Storage.getConfig();

  // Re-create alarm if monitoring was active before browser restart
  if (config.isMonitoring) {
    await Logger.info('Resuming monitoring after restart');
    await startMonitoring(false); // Don't send start message on resume
  } else {
    await Storage.updateState({ status: 'paused' });
  }

  await Logger.info('Background script ready');
}

init().catch(e => console.error('[USVisaMonitor] Init failed:', e));
