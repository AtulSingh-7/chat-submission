const express = require('express');
const authMiddleware = require('../middleware/auth');
const asyncHandler = require('../middleware/asyncHandler');
const messagesController = require('../controllers/messagesController');
const conversationsController = require('../controllers/conversationsController');

const router = express.Router();

router.use(authMiddleware);

router.post('/messages', asyncHandler(messagesController.sendMessage));
router.get('/conversations', asyncHandler(conversationsController.listConversations));
router.get(
  '/conversations/:id/messages',
  asyncHandler(conversationsController.getMessages)
);

module.exports = router;
