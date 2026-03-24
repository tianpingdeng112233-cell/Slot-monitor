/**
 * lib/telegram.js
 * Telegram Bot API integration.
 * Depends on: Logger (logger.js)
 */

const Telegram = {
  API_BASE: 'https://api.telegram.org',

  /**
   * Send a message via Telegram Bot API.
   * Uses HTML parse_mode for rich formatting.
   *
   * @param {string} botToken
   * @param {string|number} chatId
   * @param {string} text - HTML-formatted message
   */
  async sendMessage(botToken, chatId, text) {
    if (!botToken || !chatId) {
      throw new Error('Telegram bot token or chat ID is not configured.');
    }

    const url = `${Telegram.API_BASE}/bot${botToken}/sendMessage`;

    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: String(chatId),
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      });
    } catch (networkErr) {
      throw new Error(`Network error sending Telegram message: ${networkErr.message}`);
    }

    if (!response.ok) {
      let body = '';
      try { body = await response.text(); } catch {}
      throw new Error(`Telegram API returned ${response.status}: ${body}`);
    }

    const result = await response.json();
    if (!result.ok) {
      throw new Error(`Telegram API error: ${result.description}`);
    }

    await Logger.info('Telegram message sent', { chatId });
    return result;
  },

  /**
   * Send a test message to verify configuration.
   */
  async sendTest(botToken, chatId) {
    return Telegram.sendMessage(
      botToken,
      chatId,
      '✅ <b>US Visa London Monitor</b>\n\nTest message — connection successful!\n\n<i>Your monitor is correctly configured.</i>'
    );
  },

  /**
   * Build the notification message for a matched slot.
   *
   * @param {string} date - "YYYY-MM-DD"
   * @param {string[]} times - Array of time strings, e.g. ["08:00", "08:30"]
   */
  buildSlotMessage(date, times) {
    const dateFormatted = new Date(date + 'T00:00:00').toLocaleDateString('en-GB', {
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    });

    let msg = `🎯 <b>US Visa London — Slot Available!</b>\n\n`;
    msg += `📅 <b>Date:</b> ${dateFormatted}\n`;

    if (times && times.length > 0) {
      msg += `🕐 <b>Available times:</b> ${times.map(t => `<code>${t}</code>`).join('  ')}\n`;
    } else {
      msg += `🕐 <b>Times:</b> Date appeared but no time slots found yet — check manually.\n`;
    }

    msg += `\n`;
    msg += `🔗 <a href="https://ais.usvisa-info.com/en-gb/niv/">Book your appointment →</a>\n`;
    msg += `\n<i>Sent by US Visa London Slot Monitor</i>`;

    return msg;
  },

  /**
   * Build an error/warning alert message.
   */
  buildErrorMessage(errorMsg) {
    return (
      `⚠️ <b>US Visa Monitor — Alert</b>\n\n` +
      `<b>Error:</b> ${errorMsg}\n\n` +
      `<i>Please check your browser extension.</i>`
    );
  },

  /**
   * Build the "monitor started" message.
   */
  buildStartMessage(intervalMinutes) {
    return (
      `🟢 <b>US Visa London Monitor Started</b>\n\n` +
      `Monitoring London (UK Embassy) for available appointment slots.\n` +
      `Check interval: every <b>${intervalMinutes} min</b>\n\n` +
      `<i>You will be notified when a slot matching your criteria appears.</i>`
    );
  },
};
