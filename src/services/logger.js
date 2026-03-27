const { BOT_NAME } = require('../config/constants');

const prefix = `[${BOT_NAME}]`;

function ts() {
  return new Date().toISOString();
}

module.exports = {
  info(msg, meta) {
    if (meta !== undefined) console.log(ts(), prefix, msg, meta);
    else console.log(ts(), prefix, msg);
  },
  warn(msg, meta) {
    if (meta !== undefined) console.warn(ts(), prefix, msg, meta);
    else console.warn(ts(), prefix, msg);
  },
  error(msg, err) {
    if (err && err.stack) console.error(ts(), prefix, msg, err.stack);
    else if (err !== undefined) console.error(ts(), prefix, msg, err);
    else console.error(ts(), prefix, msg);
  },
};
