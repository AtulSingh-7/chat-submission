const HttpError = require('../errors/HttpError');
const { MAX_CONTENT_LENGTH } = require('../constants');
const { withTransaction } = require('../utils/withTransaction');
const userRepository = require('../repositories/userRepository');
const conversationRepository = require('../repositories/conversationRepository');
const conversationParticipantRepository = require('../repositories/conversationParticipantRepository');
const messageRepository = require('../repositories/messageRepository');

function validateSendMessageInput(senderId, receiverId, content) {
  if (!Number.isInteger(receiverId) || receiverId <= 0) {
    throw new HttpError(400, 'Invalid receiverId');
  }

  if (senderId === receiverId) {
    throw new HttpError(400, 'Cannot message yourself');
  }

  if (typeof content !== 'string') {
    throw new HttpError(400, 'Message content is required');
  }

  const trimmedContent = content.trim();

  if (trimmedContent.length === 0) {
    throw new HttpError(400, 'Message content cannot be empty');
  }

  if (trimmedContent.length > MAX_CONTENT_LENGTH) {
    throw new HttpError(400, 'Message content is too long');
  }

  return trimmedContent;
}

class MessageService {
  async sendMessage(senderId, receiverId, content) {
    const trimmedContent = validateSendMessageInput(senderId, receiverId, content);

    const receiver = await userRepository.findById(receiverId);
    if (!receiver) {
      throw new HttpError(404, 'Receiver not found');
    }

    return withTransaction(async (client) => {
      let conversation = await conversationRepository.findDirectConversation(
        senderId,
        receiverId,
        client
      );

      if (!conversation) {
        conversation = await conversationRepository.createDirectConversation(
          senderId,
          receiverId,
          client
        );
      }

      await conversationParticipantRepository.addParticipant(
        conversation.id,
        senderId,
        client
      );
      await conversationParticipantRepository.addParticipant(
        conversation.id,
        receiverId,
        client
      );

      const message = await messageRepository.createMessage(
        conversation.id,
        senderId,
        trimmedContent,
        client
      );

      await conversationRepository.touchUpdatedAt(conversation.id, client);

      return {
        messageId: message.id,
        conversationId: conversation.id,
        createdAt: message.created_at,
      };
    });
  }
}

module.exports = new MessageService();
