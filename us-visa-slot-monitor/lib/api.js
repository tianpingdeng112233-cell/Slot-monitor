/**
 * lib/api.js
 * API calls to ais.usvisa-info.com.
 *
 * Strategy: use browser.tabs.executeScript to inject a one-shot async fetch
 * directly into the appointment tab's page context.
 *
 * Why this beats message-passing:
 *  - Works regardless of when the tab was opened (no "Receiving end does not exist")
 *  - No content script pre-loading required
 *  - Runs as same-origin → session cookies included, no CORS
 *  - Firefox MV2 awaits a Promise returned by executeScript code
 *
 * Depends on: Utils (utils.js), Logger (logger.js)
 */

const BASE_URL = 'https://ais.usvisa-info.com';
const FACILITY_ID = 17; // London Embassy

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status; // HTTP status or 0 for network/script errors
  }
}

const Api = {
  FACILITY_ID,

  /**
   * Fetch all available appointment dates for London.
   * Returns Array<{ date: "YYYY-MM-DD", business_day: boolean }>.
   */
  async getAvailableDates(scheduleId, tabId) {
    const url =
      `${BASE_URL}/en-gb/niv/schedule/${scheduleId}` +
      `/appointment/days/${FACILITY_ID}.json?appointments[expedite]=false`;
    await Logger.info('Fetching available dates', { url });
    return Api._fetchJson(url, tabId);
  },

  /**
   * Fetch available times for a specific date.
   * Returns { available_times: [...], business_times: [...] }.
   */
  async getAvailableTimes(scheduleId, date, tabId) {
    const url =
      `${BASE_URL}/en-gb/niv/schedule/${scheduleId}` +
      `/appointment/times/${FACILITY_ID}.json?date=${date}&appointments[expedite]=false`;
    await Logger.info('Fetching available times', { url, date });
    return Api._fetchJson(url, tabId);
  },

  // ---- Internal ----

  async _fetchJson(url, tabId) {
    const response = await Api._executeScriptFetch(tabId, url);

    if (!response.ok) {
      const status = response.status;
      if (status === 401 || status === 403 || status === 419) {
        throw new ApiError(`Session expired or unauthorized (HTTP ${status})`, status);
      }
      throw new ApiError(`HTTP error ${status}: ${response.error || ''}`, status);
    }

    const text = response.text || '';

    // Detect HTML redirect (login page / error page after session expiry)
    if (
      text.trimStart().startsWith('<') ||
      text.includes('<!DOCTYPE') ||
      text.includes('<html')
    ) {
      throw new ApiError(
        'Session expired — received HTML instead of JSON. Please log back in.',
        401
      );
    }

    if (!text.trim()) {
      throw new ApiError('Empty response from server', 0);
    }

    try {
      return JSON.parse(text);
    } catch {
      throw new ApiError(`Invalid JSON: ${text.substring(0, 200)}`, 0);
    }
  },

  /**
   * Inject an async fetch directly into the tab page context via executeScript.
   *
   * This is the core trick:
   *  - Runs inside the page (same origin, carries session cookies)
   *  - Returns a JSON-serialised result back to background
   *  - Firefox MV2 tabs.executeScript awaits a returned Promise
   *  - No content script message channel needed → no "Receiving end" errors
   */
  async _executeScriptFetch(tabId, url) {
    // JSON.stringify the URL so it is safe to embed in the code string
    const urlLiteral = JSON.stringify(url);

    const code = `
      (async function() {
        try {
          const csrfMeta = document.querySelector('meta[name="csrf-token"]');
          const csrf = csrfMeta ? csrfMeta.getAttribute('content') : '';

          const resp = await fetch(${urlLiteral}, {
            method: 'GET',
            credentials: 'include',
            headers: {
              'Accept': 'application/json, text/plain, */*',
              'X-Requested-With': 'XMLHttpRequest',
              'X-CSRF-Token': csrf
            }
          });

          const text = await resp.text();
          return JSON.stringify({
            ok: resp.ok,
            status: resp.status,
            text: text,
            error: null
          });
        } catch (e) {
          return JSON.stringify({
            ok: false,
            status: 0,
            text: '',
            error: e.message || 'Unknown fetch error'
          });
        }
      })()
    `;

    let results;
    try {
      results = await Utils.browser.tabs.executeScript(tabId, { code });
    } catch (e) {
      // executeScript itself failed (tab closed, navigated away, permission issue, etc.)
      throw new ApiError(
        `Could not run script in appointment tab: ${e.message}. ` +
        'Try refreshing the appointment page.',
        0
      );
    }

    if (!results || results.length === 0 || results[0] == null) {
      throw new ApiError(
        'Script ran but returned no result — the appointment tab may have navigated away.',
        0
      );
    }

    try {
      return JSON.parse(results[0]);
    } catch {
      throw new ApiError(`Unexpected script result: ${String(results[0]).substring(0, 100)}`, 0);
    }
  },
};
