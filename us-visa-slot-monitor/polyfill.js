/**
 * polyfill.js
 * Minimal browser/chrome compatibility shim for popup, options, and logs pages.
 * This file is included FIRST in popup.html, options.html, logs.html.
 */
/* global chrome */
// eslint-disable-next-line no-unused-vars
const _browser = typeof browser !== 'undefined' ? browser : chrome;
