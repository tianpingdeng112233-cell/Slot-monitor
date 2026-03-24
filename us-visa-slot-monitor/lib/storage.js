/**
 * lib/storage.js
 * Persistent storage operations using browser.storage.local.
 * Provides typed access to: config, state, notifiedSlots, logs.
 */

const Storage = {
  /** Default configuration values. */
  DEFAULT_CONFIG: {
    pollIntervalMinutes: 30,
    // 'whitelist' | 'range' | 'before_or_equal'
    matchMode: 'before_or_equal',
    whitelistDates: [],      // e.g. ["2026-07-06", "2026-07-08"]
    rangeStart: '',           // e.g. "2026-07-01"
    rangeEnd: '',             // e.g. "2026-07-15"
    beforeOrEqualDate: '',    // e.g. "2026-07-10"
    telegramBotToken: '',
    telegramChatId: '',
    enableErrorAlerts: true,
    enableStartMessage: false,
    isMonitoring: false,
    // Auto-login credentials (stored locally, never transmitted except to the visa site)
    enableAutoLogin: false,
    loginEmail: '',
    loginPassword: '',
  },

  /** Default runtime state. */
  DEFAULT_STATE: {
    status: 'paused',            // 'running' | 'paused' | 'error'
    lastCheckTime: null,         // Unix ms
    nextCheckTime: null,         // Unix ms
    lastError: null,             // string | null
    lastAvailableDates: [],      // all available dates from last check
    lastMatchedSlots: [],        // matched dates from last check
    sessionOk: null,             // true | false | null (unknown)
    appointmentTabFound: false,
    scheduleId: null,
  },

  // ---- Config ----

  async getConfig() {
    const result = await Utils.browser.storage.local.get('config');
    return Object.assign({}, Storage.DEFAULT_CONFIG, result.config || {});
  },

  async setConfig(config) {
    await Utils.browser.storage.local.set({ config });
  },

  // ---- State ----

  async getState() {
    const result = await Utils.browser.storage.local.get('state');
    return Object.assign({}, Storage.DEFAULT_STATE, result.state || {});
  },

  async setState(state) {
    await Utils.browser.storage.local.set({ state });
  },

  async updateState(partial) {
    const current = await Storage.getState();
    await Storage.setState(Object.assign({}, current, partial));
  },

  // ---- Notified Slots (dedup) ----

  async getNotifiedSlots() {
    const result = await Utils.browser.storage.local.get('notifiedSlots');
    return result.notifiedSlots || {};
  },

  async setNotifiedSlots(slots) {
    await Utils.browser.storage.local.set({ notifiedSlots: slots });
  },

  async markSlotNotified(key) {
    const slots = await Storage.getNotifiedSlots();
    slots[key] = Date.now();
    await Storage.setNotifiedSlots(slots);
  },

  async isSlotNotified(key) {
    const slots = await Storage.getNotifiedSlots();
    return !!slots[key];
  },

  async clearNotifiedSlots() {
    await Utils.browser.storage.local.set({ notifiedSlots: {} });
  },

  // ---- Logs ----

  MAX_LOGS: 200,

  async getLogs() {
    const result = await Utils.browser.storage.local.get('logs');
    return result.logs || [];
  },

  async addLog(entry) {
    const logs = await Storage.getLogs();
    logs.unshift(entry); // newest first
    if (logs.length > Storage.MAX_LOGS) {
      logs.splice(Storage.MAX_LOGS);
    }
    await Utils.browser.storage.local.set({ logs });
  },

  async clearLogs() {
    await Utils.browser.storage.local.set({ logs: [] });
  },
};
