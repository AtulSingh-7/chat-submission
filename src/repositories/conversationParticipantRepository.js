const { getExecutor } = require('../utils/dbExecutor');

class ConversationParticipantRepository {
  async addParticipant(conversationId, userId, client) {
    const executor = getExecutor(client);

    await executor.query(
      `INSERT INTO conversation_participants (conversation_id, user_id)
       VALUES ($1, $2)
       ON CONFLICT (conversation_id, user_id) DO NOTHING`,
      [conversationId, userId]
    );
  }

  async isParticipant(conversationId, userId, client) {
    const executor = getExecutor(client);

    // Uses idx_cp_conv_user on (conversation_id, user_id).
    const result = await executor.query(
      `SELECT 1
       FROM conversation_participants
       WHERE conversation_id = $1
         AND user_id = $2
       LIMIT 1`,
      [conversationId, userId]
    );

    return result.rowCount > 0;
  }
}

module.exports = new ConversationParticipantRepository();
