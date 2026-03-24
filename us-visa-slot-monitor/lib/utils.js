/**
 * lib/utils.js
 * Browser compatibility layer and shared utilities.
 * All lib scripts are loaded as background scripts in order,
 * so they share the same global scope.
 */

// Firefox uses browser.*, Chrome uses chrome.*
// eslint-disable-next-line no-undef
const _browser = typeof browser !== 'undefined' ? browser : chrome;

const Utils = {
  browser: _browser,

  /**
   * Parse schedule ID from appointment URL.
   * e.g. https://ais.usvisa-info.com/en-gb/niv/schedule/73499726/appointment
   *   -> "73499726"
   */
  parseScheduleId(url) {
    const match = url.match(/\/schedule\/(\d+)\/appointment/);
    return match ? match[1] : null;
  },

  /**
   * Format a YYYY-MM-DD date string for display.
   */
  formatDate(dateStr) {
    if (!dateStr) return 'N/A';
    try {
      return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-GB', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        weekday: 'short',
      });
    } catch {
      return dateStr;
    }
  },

  /**
   * Format a Unix timestamp (ms) for display.
   */
  formatTimestamp(ts) {
    if (!ts) return 'Never';
    return new Date(ts).toLocaleString('en-GB', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  },

  /**
   * Generate a stable deduplication key for a date + times combination.
   * If times change, the key changes → triggers a new notification.
   */
  slotKey(date, times) {
    const timesStr = Array.isArray(times) ? [...times].sort().join(',') : '';
    return `${date}::${timesStr}`;
  },

  /**
   * Sleep for ms milliseconds.
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  },
};
