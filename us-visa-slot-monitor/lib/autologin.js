/**
 * lib/autologin.js
 * Automatic re-login when the session expires.
 *
 * Flow:
 *  1. Navigate appointment tab → sign-in page
 *  2. Wait for page load
 *  3. Fill email, password, tick policy checkbox, submit
 *  4. Wait for post-login redirect
 *  5. Navigate back to appointment page
 *  6. Select London in the consulate dropdown
 *
 * Depends on: Utils (utils.js), Logger (logger.js)
 */

const AutoLogin = {

  SIGN_IN_URL: 'https://ais.usvisa-info.com/en-gb/niv/users/sign_in',
  BASE_URL:    'https://ais.usvisa-info.com',

  /**
   * Full auto-login sequence.
   * @param {number} tabId
   * @param {string} scheduleId
   * @param {{ email: string, password: string }} credentials
   * @returns {{ ok: boolean, error?: string }}
   */
  async attemptAutoLogin(tabId, scheduleId, credentials) {
    const { email, password } = credentials;
    await Logger.info('AutoLogin: starting login sequence', { tabId, scheduleId });

    try {
      // ── Step 1: Navigate directly to sign-in page ──────────────────
      await AutoLogin._navigateAndWait(tabId, AutoLogin.SIGN_IN_URL);
      // Give Rails + JS time to finish rendering
      await Utils.sleep(2000);

      // ── Step 2: Fill the login form ────────────────────────────────
      const formResult = await AutoLogin._submitLoginForm(tabId, email, password);
      if (!formResult.ok) {
        throw new Error(`Login form: ${formResult.error}`);
      }
      await Logger.info('AutoLogin: form submitted, waiting for redirect...');

      // ── Step 3: Wait for the post-login navigation ─────────────────
      await AutoLogin._waitForTabLoad(tabId);
      await Utils.sleep(2000);

      // ── Step 4: Verify we are no longer on the sign-in page ────────
      const tab = await Utils.browser.tabs.get(tabId);
      if (tab.url && tab.url.includes('/users/sign_in')) {
        // Still on sign-in → login failed (wrong credentials, or error msg)
        const errText = await AutoLogin._getPageErrorText(tabId);
        throw new Error(`Login rejected by server${errText ? ': ' + errText : '. Check your email/password.'}`);
      }
      await Logger.info('AutoLogin: login succeeded', { landedOn: tab.url });

      // ── Step 5: Navigate to appointment page ───────────────────────
      const appointmentUrl =
        `${AutoLogin.BASE_URL}/en-gb/niv/schedule/${scheduleId}/appointment`;
      await AutoLogin._navigateAndWait(tabId, appointmentUrl);
      await Utils.sleep(2500);

      // ── Step 6: Select London in the consulate dropdown ────────────
      // This keeps the page state clean for any manual use.
      // The API calls themselves don't depend on it.
      await AutoLogin._selectLondon(tabId);
      await Utils.sleep(800);

      await Logger.info('AutoLogin: complete — session restored');
      return { ok: true };

    } catch (e) {
      await Logger.error('AutoLogin: failed', e.message);
      return { ok: false, error: e.message };
    }
  },

  // ── Private helpers ──────────────────────────────────────────────────

  /**
   * Navigate a tab to a URL and wait until it finishes loading.
   */
  _navigateAndWait(tabId, url) {
    return new Promise((resolve) => {
      let resolved = false;

      const done = () => {
        if (resolved) return;
        resolved = true;
        Utils.browser.tabs.onUpdated.removeListener(listener);
        clearTimeout(timer);
        resolve();
      };

      const listener = (changedTabId, changeInfo) => {
        if (changedTabId === tabId && changeInfo.status === 'complete') done();
      };

      // Safety timeout: 30 s
      const timer = setTimeout(done, 30000);

      // Register listener BEFORE calling tabs.update to avoid race condition
      Utils.browser.tabs.onUpdated.addListener(listener);
      Utils.browser.tabs.update(tabId, { url }).catch(done);
    });
  },

  /**
   * Wait for a tab to finish a navigation it has already started.
   */
  _waitForTabLoad(tabId) {
    return new Promise((resolve) => {
      let resolved = false;

      const done = () => {
        if (resolved) return;
        resolved = true;
        Utils.browser.tabs.onUpdated.removeListener(listener);
        clearTimeout(timer);
        resolve();
      };

      const listener = (changedTabId, changeInfo) => {
        if (changedTabId === tabId && changeInfo.status === 'complete') done();
      };

      const timer = setTimeout(done, 30000);
      Utils.browser.tabs.onUpdated.addListener(listener);
    });
  },

  /**
   * Inject a script that fills in and submits the login form.
   * Handles the "You need to sign in" modal if it appears.
   */
  async _submitLoginForm(tabId, email, password) {
    const emailLiteral    = JSON.stringify(email);
    const passwordLiteral = JSON.stringify(password);

    const code = `
      (async function() {
        try {
          // 1. Dismiss any "You need to sign in" SweetAlert / Bootstrap modal
          const modalOkSelectors = [
            '.swal2-confirm',       // SweetAlert2 OK button
            '.sweet-alert button',  // Old SweetAlert
            '.modal .btn-primary',  // Bootstrap primary button in modal
            '[data-dismiss="modal"]',
            '.modal-footer .btn',
          ];
          for (const sel of modalOkSelectors) {
            const btn = document.querySelector(sel);
            if (btn) { btn.click(); break; }
          }
          await new Promise(r => setTimeout(r, 700));

          // 2. Find email field
          const emailEl = document.querySelector(
            '#user_email, input[name="user[email]"], input[type="email"]'
          );
          if (!emailEl) return JSON.stringify({ ok: false, error: 'Email field not found on page' });

          // 3. Find password field
          const passEl = document.querySelector(
            '#user_password, input[name="user[password]"], input[type="password"]'
          );
          if (!passEl) return JSON.stringify({ ok: false, error: 'Password field not found on page' });

          // 4. Fill email (simulate native input so Rails/React sees the value)
          const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype, 'value'
          ).set;
          nativeInputValueSetter.call(emailEl, ${emailLiteral});
          emailEl.dispatchEvent(new Event('input',  { bubbles: true }));
          emailEl.dispatchEvent(new Event('change', { bubbles: true }));

          // 5. Fill password
          nativeInputValueSetter.call(passEl, ${passwordLiteral});
          passEl.dispatchEvent(new Event('input',  { bubbles: true }));
          passEl.dispatchEvent(new Event('change', { bubbles: true }));

          await new Promise(r => setTimeout(r, 300));

          // 6. Tick the policy checkbox if present and unticked
          const checkboxSelectors = [
            '#policy_confirmed',
            'input[name="policy_confirmed"]',
            'input[id*="policy"]',
            'input[name*="policy"]',
            // Fallback: any checkbox on the form
            'form input[type="checkbox"]',
          ];
          for (const sel of checkboxSelectors) {
            const cb = document.querySelector(sel);
            if (cb && !cb.checked) { cb.click(); break; }
          }
          await new Promise(r => setTimeout(r, 300));

          // 7. Click submit
          const submitEl = document.querySelector(
            'input[type="submit"], button[type="submit"], input[name="commit"]'
          );
          if (!submitEl) return JSON.stringify({ ok: false, error: 'Submit button not found on page' });
          submitEl.click();

          return JSON.stringify({ ok: true });
        } catch (e) {
          return JSON.stringify({ ok: false, error: e.message });
        }
      })()
    `;

    let results;
    try {
      results = await Utils.browser.tabs.executeScript(tabId, { code });
    } catch (e) {
      return { ok: false, error: `executeScript failed: ${e.message}` };
    }

    if (!results || results[0] == null) {
      return { ok: false, error: 'Login script returned no result' };
    }
    try {
      return JSON.parse(results[0]);
    } catch {
      return { ok: false, error: 'Could not parse login script result' };
    }
  },

  /**
   * Select London (facility_id=17) in the Consular Section dropdown.
   * Best-effort — failure here won't break monitoring.
   */
  async _selectLondon(tabId) {
    try {
      await Utils.browser.tabs.executeScript(tabId, {
        code: `
          (function() {
            const sel = document.querySelector(
              '#appointments_consulate_id, select[id*="consulate"], select[name*="consulate"]'
            );
            if (!sel) return false;
            // Prefer value "17", fall back to any option whose text is "London"
            const opt = Array.from(sel.options).find(
              o => o.value === '17' || o.text.trim().toLowerCase() === 'london'
            );
            if (!opt) return false;
            sel.value = opt.value;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
          })()
        `
      });
    } catch (e) {
      await Logger.warning('AutoLogin: could not select London dropdown', e.message);
    }
  },

  /**
   * Try to extract the server-side error message from the sign-in page
   * (e.g. "Invalid email or password").
   */
  async _getPageErrorText(tabId) {
    try {
      const results = await Utils.browser.tabs.executeScript(tabId, {
        code: `
          (function() {
            const el = document.querySelector(
              '.alert-danger, .alert-error, #error_explanation, .error, [class*="error"]'
            );
            return el ? el.innerText.trim().substring(0, 200) : '';
          })()
        `
      });
      return (results && results[0]) ? results[0] : '';
    } catch {
      return '';
    }
  },
};
