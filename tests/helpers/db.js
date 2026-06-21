require('dotenv').config();

const pool = require('../../src/db/pool');

async function resetDatabase() {
  await pool.query('DELETE FROM messages');
  await pool.query('DELETE FROM conversation_participants');
  await pool.query('DELETE FROM conversations');
  await pool.query('DELETE FROM users');
  await pool.query(`
    INSERT INTO users (id, name) VALUES
      (1, 'Atul'),
      (2, 'Rahul'),
      (3, 'Sam')
  `);
}

module.exports = {
  pool,
  resetDatabase,
};
