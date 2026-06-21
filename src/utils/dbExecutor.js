const pool = require('../db/pool');

function getExecutor(client) {
  return client || pool;
}

module.exports = { getExecutor };
