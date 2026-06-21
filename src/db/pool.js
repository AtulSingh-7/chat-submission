const { Pool, types } = require('pg');

// Return BIGINT/BIGSERIAL ids as JavaScript numbers for this app size.
types.setTypeParser(20, (value) => parseInt(value, 10));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL pool error', error);
});

module.exports = pool;
