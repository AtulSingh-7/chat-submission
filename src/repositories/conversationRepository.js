const { getExecutor } = require('../utils/dbExecutor');
const { canonicalizePair } = require('../utils/canonicalPair');

class ConversationRepository {
  async findDirectConversation(userAId, userBId, client) {
    const { userLowId, userHighId } = canonicalizePair(userAId, userBId);
    const executor = getExecutor(client);

    // Uses UNIQUE (user_low_id, user_high_id) btree index for point lookup.
    const result = await executor.query(
      `SELECT id, user_low_id, user_high_id, created_at, updated_at
       FROM conversations
       WHERE user_low_id = $1 AND user_high_id = $2`,
      [userLowId, userHighId]
    );

    return result.rows[0] ?? null;
  }

  async createDirectConversation(userAId, userBId, client) {
    const { userLowId, userHighId } = canonicalizePair(userAId, userBId);
    const executor = getExecutor(client);

    // ON CONFLICT leverages conversations_user_pair_unique.
    // DO UPDATE is a no-op that allows RETURNING the existing row after a race.
    const result = await executor.query(
      `INSERT INTO conversations (user_low_id, user_high_id)
       VALUES ($1, $2)
       ON CONFLICT (user_low_id, user_high_id) DO UPDATE
         SET updated_at = conversations.updated_at
       RETURNING id, user_low_id, user_high_id, created_at, updated_at`,
      [userLowId, userHighId]
    );

    return result.rows[0];
  }

  async touchUpdatedAt(conversationId, client) {
    const executor = getExecutor(client);

    const result = await executor.query(
      `UPDATE conversations
       SET updated_at = now()
       WHERE id = $1
       RETURNING id, updated_at`,
      [conversationId]
    );

    return result.rows[0] ?? null;
  }

  async findById(conversationId, client) {
    const executor = getExecutor(client);
    const result = await executor.query(
      `SELECT id, user_low_id, user_high_id, created_at, updated_at
       FROM conversations
       WHERE id = $1`,
      [conversationId]
    );

    return result.rows[0] ?? null;
  }

  async listConversationsForUser(userId, client) {
    const executor = getExecutor(client);

    // idx_cp_user: filter rows in conversation_participants by user_id.
    // idx_conv_updated_at: supports ORDER BY updated_at DESC.
    // idx_msg_conv_id: LATERAL subquery fetches latest message via (conversation_id, id DESC).
    const result = await executor.query(
      `SELECT
         c.id AS conversation_id,
         c.updated_at,
         other_user.id AS other_user_id,
         other_user.name AS other_user_name,
         lm.id AS last_message_id,
         lm.content AS last_message_content,
         lm.sender_id AS last_message_sender_id,
         lm.created_at AS last_message_created_at
       FROM conversation_participants cp
       INNER JOIN conversations c ON c.id = cp.conversation_id
       INNER JOIN conversation_participants other_cp
         ON other_cp.conversation_id = c.id
        AND other_cp.user_id <> cp.user_id
       INNER JOIN users other_user ON other_user.id = other_cp.user_id
       LEFT JOIN LATERAL (
         SELECT m.id, m.content, m.sender_id, m.created_at
         FROM messages m
         WHERE m.conversation_id = c.id
         ORDER BY m.id DESC
         LIMIT 1
       ) lm ON true
       WHERE cp.user_id = $1
       ORDER BY c.updated_at DESC`,
      [userId]
    );

    return result.rows.map((row) => ({
      conversationId: row.conversation_id,
      updatedAt: row.updated_at,
      otherParticipant: {
        userId: row.other_user_id,
        name: row.other_user_name,
      },
      lastMessage: row.last_message_id
        ? {
            messageId: row.last_message_id,
            content: row.last_message_content,
            senderId: row.last_message_sender_id,
            createdAt: row.last_message_created_at,
          }
        : null,
    }));
  }
}

module.exports = new ConversationRepository();
