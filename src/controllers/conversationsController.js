const HttpError = require('../errors/HttpError');
const conversationService = require('../services/conversationService');

function parseConversationId(value) {
  const conversationId = Number.parseInt(value, 10);

  if (!Number.isInteger(conversationId) || conversationId <= 0) {
    throw new HttpError(400, 'Invalid conversation id');
  }

  return conversationId;
}

function parseOptionalIntQuery(value, errorMessage) {
  if (value == null || value === '') {
    return undefined;
  }

  const parsed = Number.parseInt(value, 10);

  if (!Number.isInteger(parsed)) {
    throw new HttpError(400, errorMessage);
  }

  return parsed;
}

async function listConversations(req, res) {
  const result = await conversationService.listConversations(req.userId);
  res.status(200).json(result);
}

async function getMessages(req, res) {
  const conversationId = parseConversationId(req.params.id);
  const beforeMessageId = parseOptionalIntQuery(
    req.query.before,
    'Invalid before cursor'
  );
  const limit = parseOptionalIntQuery(req.query.limit, 'Invalid limit');

  const result = await conversationService.getMessages(
    req.userId,
    conversationId,
    beforeMessageId ?? null,
    limit
  );

  res.status(200).json(result);
}

module.exports = {
  listConversations,
  getMessages,
};
