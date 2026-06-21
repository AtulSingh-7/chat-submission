const { getExecutor } = require('../utils/dbExecutor');

class MessageRepository {
  async createMessage(conversationId, senderId, content, client) {
    const executor = getExecutor(client);

    const result = await executor.query(
      `INSERT INTO messages (conversation_id, sender_id, content)
       VALUES ($1, $2, $3)
       RETURNING id, conversation_id, sender_id, content, created_at`,
      [conversationId, senderId, content]
    );

    return result.rows[0];
  }

  async getMessagesBeforeCursor(conversationId, beforeMessageId, limit, client) {
    const executor = getExecutor(client);

    if (beforeMessageId == null) {
      // First page: idx_msg_conv_id supports WHERE conversation_id + ORDER BY id DESC.
      const result = await executor.query(
        `SELECT id, sender_id, content, created_at
         FROM messages
         WHERE conversation_id = $1
         ORDER BY id DESC
         LIMIT $2`,
        [conversationId, limit]
      );

      return result.rows;
    }

    // Next pages: same index; id < cursor walks backward in monotonic order.
    const result = await executor.query(
      `SELECT id, sender_id, content, created_at
       FROM messages
       WHERE conversation_id = $1
         AND id < $2
       ORDER BY id DESC
       LIMIT $3`,
      [conversationId, beforeMessageId, limit]
    );

    return result.rows;
  }
}

module.exports = new MessageRepository();
