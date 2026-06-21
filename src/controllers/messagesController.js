const HttpError = require('../errors/HttpError');
const messageService = require('../services/messageService');

function parseReceiverId(value) {
  if (value == null) {
    throw new HttpError(400, 'receiverId is required');
  }

  const receiverId = Number.parseInt(value, 10);

  if (!Number.isInteger(receiverId) || receiverId <= 0) {
    throw new HttpError(400, 'Invalid receiverId');
  }

  return receiverId;
}

async function sendMessage(req, res) {
  const receiverId = parseReceiverId(req.body.receiverId);
  const { content } = req.body;

  const result = await messageService.sendMessage(req.userId, receiverId, content);

  res.status(201).json(result);
}

module.exports = {
  sendMessage,
};
