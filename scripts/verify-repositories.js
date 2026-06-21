require('dotenv').config();

const pool = require('../src/db/pool');
const userRepository = require('../src/repositories/userRepository');
const conversationRepository = require('../src/repositories/conversationRepository');
const conversationParticipantRepository = require('../src/repositories/conversationParticipantRepository');
const messageRepository = require('../src/repositories/messageRepository');

async function resetFixtures(client) {
  await client.query('DELETE FROM messages');
  await client.query('DELETE FROM conversation_participants');
  await client.query('DELETE FROM conversations');
  await client.query('DELETE FROM users');
  await client.query(`
    INSERT INTO users (id, name) VALUES
      (1, 'Atul'),
      (2, 'Rahul')
  `);
}

async function main() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await resetFixtures(client);

    let conversation = await conversationRepository.findDirectConversation(1, 2, client);
    if (conversation) {
      throw new Error('Expected no conversation before create');
    }

    conversation = await conversationRepository.createDirectConversation(1, 2, client);
    await conversationParticipantRepository.addParticipant(conversation.id, 1, client);
    await conversationParticipantRepository.addParticipant(conversation.id, 2, client);

    const message = await messageRepository.createMessage(
      conversation.id,
      1,
      'Hello Rahul',
      client
    );
    await conversationRepository.touchUpdatedAt(conversation.id, client);

    const isParticipant = await conversationParticipantRepository.isParticipant(
      conversation.id,
      1,
      client
    );
    if (!isParticipant) {
      throw new Error('Expected user 1 to be a participant');
    }

    const messages = await messageRepository.getMessagesBeforeCursor(
      conversation.id,
      null,
      20,
      client
    );
    if (messages.length !== 1 || messages[0].content !== 'Hello Rahul') {
      throw new Error('Unexpected first page of messages');
    }

    const conversations = await conversationRepository.listConversationsForUser(1, client);
    if (conversations.length !== 1 || conversations[0].lastMessage.content !== 'Hello Rahul') {
      throw new Error('Unexpected conversation list');
    }

    const existing = await conversationRepository.findDirectConversation(2, 1, client);
    if (!existing || existing.id !== conversation.id) {
      throw new Error('Expected pair lookup to reuse conversation');
    }

    await client.query('ROLLBACK');
    console.log('Repository smoke test passed');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
