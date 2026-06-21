const HttpError = require('../errors/HttpError');
const {
  DEFAULT_MESSAGE_LIMIT,
  MAX_MESSAGE_LIMIT,
} = require('../constants');
const conversationRepository = require('../repositories/conversationRepository');
const conversationParticipantRepository = require('../repositories/conversationParticipantRepository');
const messageRepository = require('../repositories/messageRepository');

function normalizeLimit(limit) {
  if (limit == null) {
    return DEFAULT_MESSAGE_LIMIT;
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_MESSAGE_LIMIT) {
    throw new HttpError(400, 'Invalid limit');
  }

  return limit;
}

function normalizeBeforeMessageId(beforeMessageId) {
  if (beforeMessageId == null) {
    return null;
  }

  if (!Number.isInteger(beforeMessageId) || beforeMessageId <= 0) {
    throw new HttpError(400, 'Invalid before cursor');
  }

  return beforeMessageId;
}

function mapMessageRow(row) {
  return {
    messageId: row.id,
    senderId: row.sender_id,
    content: row.content,
    createdAt: row.created_at,
  };
}

function buildPaginatedResult(rows, limit) {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const messages = pageRows.map(mapMessageRow);

  return {
    messages,
    nextCursor: hasMore ? pageRows[pageRows.length - 1].id : null,
    hasMore,
  };
}

class ConversationService {
  async listConversations(userId) {
    const conversations = await conversationRepository.listConversationsForUser(
      userId
    );

    return { conversations };
  }

  async getMessages(userId, conversationId, beforeMessageId, limit) {
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      throw new HttpError(400, 'Invalid conversation id');
    }

    const normalizedLimit = normalizeLimit(limit);
    const normalizedBefore = normalizeBeforeMessageId(beforeMessageId);

    const conversation = await conversationRepository.findById(conversationId);
    if (!conversation) {
      throw new HttpError(404, 'Conversation not found');
    }

    const isParticipant = await conversationParticipantRepository.isParticipant(
      conversationId,
      userId
    );
    if (!isParticipant) {
      throw new HttpError(403, 'Forbidden');
    }

    const rows = await messageRepository.getMessagesBeforeCursor(
      conversationId,
      normalizedBefore,
      normalizedLimit + 1
    );

    return buildPaginatedResult(rows, normalizedLimit);
  }
}

module.exports = new ConversationService();
