/**
 * lib/matcher.js
 * Date matching logic — three modes supported.
 * No external dependencies.
 */

const Matcher = {
  /**
   * Given an array of date objects from the API and a config, return
   * the list of date strings that match the configured rule.
   *
   * @param {Array<{date: string, business_day: boolean}>} availableDates
   * @param {object} config - Storage config object
   * @returns {string[]} - Array of matched "YYYY-MM-DD" strings
   */
  match(availableDates, config) {
    if (!Array.isArray(availableDates)) return [];

    return availableDates
      .filter(item => {
        // Only consider business days
        if (!item || !item.date || !item.business_day) return false;
        return Matcher._matchesRule(item.date, config);
      })
      .map(item => item.date);
  },

  /**
   * Test a single date string against the configured rule.
   *
   * @param {string} date - "YYYY-MM-DD"
   * @param {object} config
   * @returns {boolean}
   */
  _matchesRule(date, config) {
    switch (config.matchMode) {
      case 'whitelist': {
        const list = Array.isArray(config.whitelistDates) ? config.whitelistDates : [];
        return list.includes(date);
      }

      case 'range': {
        const start = config.rangeStart;
        const end = config.rangeEnd;
        if (!start || !end) return false;
        // String comparison works for ISO dates YYYY-MM-DD
        return date >= start && date <= end;
      }

      case 'before_or_equal': {
        const target = config.beforeOrEqualDate;
        if (!target) return false;
        return date <= target;
      }

      default:
        return false;
    }
  },

  /**
   * Validate a config object and return any validation errors.
   * @returns {string[]} - Array of error messages (empty = valid)
   */
  validateConfig(config) {
    const errors = [];
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;

    switch (config.matchMode) {
      case 'whitelist':
        if (!config.whitelistDates || config.whitelistDates.length === 0) {
          errors.push('Whitelist mode requires at least one date.');
        } else {
          for (const d of config.whitelistDates) {
            if (!dateRe.test(d)) {
              errors.push(`Invalid date in whitelist: "${d}" (expected YYYY-MM-DD).`);
            }
          }
        }
        break;

      case 'range':
        if (!config.rangeStart || !dateRe.test(config.rangeStart)) {
          errors.push('Range mode requires a valid start date (YYYY-MM-DD).');
        }
        if (!config.rangeEnd || !dateRe.test(config.rangeEnd)) {
          errors.push('Range mode requires a valid end date (YYYY-MM-DD).');
        }
        if (config.rangeStart && config.rangeEnd && config.rangeStart > config.rangeEnd) {
          errors.push('Range start date must be before or equal to end date.');
        }
        break;

      case 'before_or_equal':
        if (!config.beforeOrEqualDate || !dateRe.test(config.beforeOrEqualDate)) {
          errors.push('Before-or-equal mode requires a valid date (YYYY-MM-DD).');
        }
        break;

      default:
        errors.push(`Unknown match mode: "${config.matchMode}".`);
    }

    return errors;
  },
};
