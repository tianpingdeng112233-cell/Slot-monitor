# US Visa London Slot Monitor

A Firefox-first (Chrome-compatible) browser extension that monitors available US visa appointment slots at the **London (UK Embassy)** and sends notifications via **Telegram** when your target dates appear.

> **This is a monitoring tool only.** It reads available dates and times and sends you notifications. It does NOT book, reschedule, click buttons, or interact with the appointment system in any way.

---

## Features

- Polls the appointment availability API every N minutes (default: 30)
- Three date-matching modes: before-or-equal, date range, specific whitelist
- Telegram Bot notifications with date + available times
- Deduplication: won't re-notify the same date+time combination
- Session/error detection: notifies you if login expires
- Popup status dashboard
- Options page for full configuration
- Log viewer with level filtering

---

## How It Works

1. You keep the appointment page open in your browser:
   `https://ais.usvisa-info.com/en-gb/niv/schedule/{YOUR_ID}/appointment`

2. The extension's background script finds this tab and reads the `schedule_id` from the URL.

3. On each check cycle, a content script (running in the appointment tab) fetches:
   ```
   /en-gb/niv/schedule/{ID}/appointment/days/17.json?appointments[expedite]=false
   ```
   This returns a JSON array of all available business days.

4. Matched dates trigger a second fetch for available times:
   ```
   /en-gb/niv/schedule/{ID}/appointment/times/17.json?date=YYYY-MM-DD&appointments[expedite]=false
   ```

5. New slots (not previously notified) trigger a Telegram message.

**Why relay through the content script?**
The content script runs in the page's origin context, so it can make credentialed same-origin requests using the user's existing session cookies — no CORS issues, no extra login needed.

---

## Installation

### Firefox (Primary)

1. Open Firefox and go to: `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on…**
3. Navigate to `E:\us-visa-slot-monitor\` and select `manifest.json`
4. The extension is now active (it will be removed when Firefox restarts)

**For permanent installation:**
- Submit to [addons.mozilla.org](https://addons.mozilla.org) after packaging, OR
- Use Firefox Developer Edition / Nightly with `xpinstall.signatures.required = false` in `about:config`
- Package: `zip -r us-visa-monitor.zip . --exclude "*.git*"` then load the `.xpi`

### Chrome / Edge (Compatible)

Chrome uses Manifest V3 by default, but this extension uses MV2 which Chrome still supports for developer loads:

1. Open Chrome and go to: `chrome://extensions/`
2. Enable **Developer mode** (toggle top-right)
3. Click **Load unpacked**
4. Select the `E:\us-visa-slot-monitor\` folder
5. The extension loads

**Chrome MV3 migration notes** (if you want to publish to Chrome Web Store):
- Change `manifest_version` to `3`
- Change `browser_action` to `action`
- Change `background.scripts` to `background.service_worker: "background.js"` and concatenate the lib files or use ES modules with `"type": "module"`
- Remove `persistent: true` from background
- `host_permissions` becomes a separate top-level key from `permissions`
- Service workers cannot use `setTimeout`/`setInterval` reliably — `browser.alarms` (already used) is the correct approach

---

## Setup Guide

### Step 1: Configure the Extension

1. Click the extension icon in the toolbar → **⚙ Settings**
2. Set your **poll interval** (default 30 min; don't go below 5 min)
3. Choose a **date matching mode**:
   - **Before or equal** (recommended): notify for any slot on or before a date you specify
   - **Date range**: notify for slots within start–end
   - **Specific dates**: whitelist exact dates
4. Configure **Telegram** (see below)
5. Click **Save Settings**

### Step 2: Set Up Telegram

1. Message [@BotFather](https://t.me/BotFather) on Telegram
2. Send `/newbot` and follow prompts → you'll get a **Bot Token** (e.g. `1234567890:ABCdef...`)
3. Start a conversation with your new bot (send any message)
4. Get your **Chat ID** by messaging [@userinfobot](https://t.me/userinfobot)
5. Enter both values in the extension's Settings page
6. Click **Send Test Message** to verify

### Step 3: Open the Appointment Page

Navigate to your appointment scheduling page in the browser:
```
https://ais.usvisa-info.com/en-gb/niv/schedule/{YOUR_SCHEDULE_ID}/appointment
```
Keep this tab open while the monitor is running.

### Step 4: Start Monitoring

Click the extension icon → **Start Monitoring**

The popup will show:
- ✓ Session: Logged in
- ✓ Appt. Page: Open
- Status: Running

---

## Project Structure

```
us-visa-slot-monitor/
├── manifest.json          # Extension manifest (MV2, Firefox-first)
├── background.js          # Main orchestration, alarm management, message hub
├── content-script.js      # Injected into appointment page; relays API fetches
├── polyfill.js            # browser/chrome compatibility shim (for UI pages)
├── popup.html/js/css      # Toolbar popup — quick status view
├── options.html/js/css    # Full settings page
├── logs.html/js/css       # Log viewer
├── icons/                 # Extension icons (16/32/48/96 px PNG)
└── lib/
    ├── utils.js           # Browser compat layer, helpers
    ├── storage.js         # storage.local operations (config, state, logs, dedup)
    ├── logger.js          # Unified logger (console + persistent storage)
    ├── api.js             # ais.usvisa-info.com API wrappers
    ├── matcher.js         # Date matching logic (3 modes)
    └── telegram.js        # Telegram Bot API client
```

### Module Dependency Order
Background loads scripts in this order (all share global scope):
```
utils.js → storage.js → logger.js → api.js → matcher.js → telegram.js → background.js
```

---

## Configuration Reference

| Setting | Default | Description |
|---------|---------|-------------|
| Poll interval | 30 min | How often to check the API |
| Match mode | before_or_equal | Which dates trigger a notification |
| Before or equal date | — | Notify for slots on or before this date |
| Range start/end | — | Notify for slots in this range |
| Whitelist dates | — | Notify only for these exact dates |
| Telegram bot token | — | Your @BotFather token |
| Telegram chat ID | — | Your numeric Telegram chat ID |
| Error alerts | On | Send Telegram message on errors |
| Start message | Off | Send Telegram message when monitoring starts |

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| "Appointment page not open" | Navigate to your appointment page and keep the tab open |
| "Session expired" | Log back in to ais.usvisa-info.com in the same browser |
| Telegram test fails | Double-check bot token and chat ID; make sure you sent your bot at least one message first |
| No notifications despite slots | Check Logs page; may be dedup — click "Clear Notification History" in Settings |
| Extension resets on Firefox restart | Load as temporary add-on resets on restart; package properly or use Firefox Developer Edition for permanent loads |

---

## Privacy & Security

- All data stays in your browser (`browser.storage.local`)
- No external server, no database, no analytics
- The only external connections are:
  - `ais.usvisa-info.com` — the visa appointment site (using your own session)
  - `api.telegram.org` — to send notifications via your own bot
- Your Telegram bot token is stored locally in browser storage
- This extension does not store, transmit, or share your personal information

---

## Limitations

- Requires the appointment page to be open in the browser while monitoring
- If the browser is closed, monitoring stops (alarms don't fire without browser running)
- Firefox temporary add-on loads are cleared on browser restart — see installation notes
- Rate limiting: be respectful; the default 30-minute interval is reasonable

---

## Future Extension Ideas

### Multi-consulate Support
- Add a consulate selector in options (facility ID map: London=17, Belfast=...)
- Store per-consulate config and run checks in parallel

### Session Auto-detection Enhancement
- Detect login page redirects more robustly by checking response URL headers
- Prompt user to log back in via browser notification with direct link

### More Granular Logging
- Tag logs with check cycle IDs for easier correlation
- Add per-cycle summary view in the logs page

### Historical Trend Chart
- Track slot availability over time (how many slots per day)
- Plot a simple bar/line chart in the logs page showing slot availability history

### Web Page Integration
- Inject a persistent status bar into the appointment page showing current monitoring state
- Highlight matched dates in the calendar with a custom marker

### Alarm Persistence Across Restarts
- Investigate using native messaging or a companion background app to keep monitoring alive even when the browser is closed

### Multiple Schedule IDs
- Support monitoring multiple schedule IDs simultaneously (for families or multiple applicants)

---

## License

MIT — for personal use. Respect the terms of service of ais.usvisa-info.com.
