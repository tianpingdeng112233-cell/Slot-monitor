/**
 * lib/logger.js
 * Unified logger that writes to console and persists to storage.local.
 * Depends on: Storage (storage.js)
 */

const Logger = {
  async _log(level, message, data) {
    const entry = {
      level,       // 'info' | 'warning' | 'error'
      message,
      data: data !== undefined ? data : null,
      timestamp: Date.now(),
    };

    // Console output
    const prefix = `[USVisaMonitor][${level.toUpperCase()}]`;
    if (level === 'error') {
      console.error(prefix, message, data !== undefined ? data : '');
    } else if (level === 'warning') {
      console.warn(prefix, message, data !== undefined ? data : '');
    } else {
      console.log(prefix, message, data !== undefined ? data : '');
    }

    // Persist to storage
    await Storage.addLog(entry);
    return entry;
  },

  info(message, data) {
    return Logger._log('info', message, data);
  },

  warning(message, data) {
    return Logger._log('warning', message, data);
  },

  error(message, data) {
    return Logger._log('error', message, data);
  },
};
