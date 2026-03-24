/**
 * content-script.js
 * Injected into: https://ais.usvisa-info.com/en-gb/niv/schedule/*/appointment*
 *
 * NOTE: Fetch relay has been moved to tabs.executeScript in lib/api.js,
 * which is more reliable (no "Receiving end does not exist" errors).
 *
 * This script's only job now is to announce to the background that an
 * appointment tab is active, helping the background log state correctly.
 */

(function () {
  'use strict';

  const _browser = typeof browser !== 'undefined' ? browser : chrome;

  // Tell the background this appointment tab is ready.
  _browser.runtime.sendMessage({
    type: 'APPOINTMENT_PAGE_LOADED',
    url: window.location.href,
  }).catch(function () {
    // Background may not be ready yet — safe to ignore.
  });

})();
