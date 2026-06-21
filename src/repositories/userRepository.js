const { getExecutor } = require('../utils/dbExecutor');

class UserRepository {
  async findById(userId, client) {
    const executor = getExecutor(client);
    const result = await executor.query(
      `SELECT id, name, created_at
       FROM users
       WHERE id = $1`,
      [userId]
    );

    return result.rows[0] ?? null;
  }

  async exists(userId, client) {
    const user = await this.findById(userId, client);
    return user !== null;
  }
}

module.exports = new UserRepository();
