require('dotenv').config();

const pool = require('../src/db/pool');
const messageService = require('../src/services/messageService');
const conversationService = require('../src/services/conversationService');
const HttpError = require('../src/errors/HttpError');

async function resetFixtures() {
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

async function expectHttpError(promise, statusCode) {
  try {
    await promise;
    throw new Error(`Expected HttpError ${statusCode}`);
  } catch (error) {
    if (!(error instanceof HttpError) || error.statusCode !== statusCode) {
      throw error;
    }
  }
}

async function main() {
  await resetFixtures();

  const firstSend = await messageService.sendMessage(1, 2, 'Hello Rahul');
  const secondSend = await messageService.sendMessage(1, 2, 'Again');

  if (firstSend.conversationId !== secondSend.conversationId) {
    throw new Error('Expected same conversation on second send');
  }

  await expectHttpError(messageService.sendMessage(1, 1, 'self'), 400);
  await expectHttpError(messageService.sendMessage(1, 99, 'missing user'), 404);
  await expectHttpError(
    conversationService.getMessages(3, firstSend.conversationId, null, 20),
    403
  );
  await expectHttpError(conversationService.getMessages(1, 99999, null, 20), 404);

  for (let index = 0; index < 21; index += 1) {
    await messageService.sendMessage(1, 2, `Message ${index}`);
  }

  const pageOne = await conversationService.getMessages(
    1,
    firstSend.conversationId,
    null,
    20
  );

  if (!pageOne.hasMore || pageOne.messages.length !== 20) {
    throw new Error('Expected first page to have hasMore=true with 20 messages');
  }

  const pageTwo = await conversationService.getMessages(
    1,
    firstSend.conversationId,
    pageOne.nextCursor,
    20
  );

  const pageOneIds = new Set(pageOne.messages.map((message) => message.messageId));
  for (const message of pageTwo.messages) {
    if (pageOneIds.has(message.messageId)) {
      throw new Error('Pagination stability failed: duplicate message across pages');
    }
  }

  const list = await conversationService.listConversations(1);
  if (list.conversations.length !== 1 || !list.conversations[0].lastMessage) {
    throw new Error('Expected one conversation with last message in list');
  }

  console.log('Service smoke test passed');
  await pool.end();
}

main().catch(async (error) => {
  console.error(error);
  await pool.end();
  process.exit(1);
});
