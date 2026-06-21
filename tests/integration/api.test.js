const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { pool, resetDatabase } = require('../helpers/db');
const { startServer } = require('../helpers/http');

describe('Direct messaging API integration', () => {
  let serverContext;

  before(() => {
    serverContext = startServer();
  });

  after(async () => {
    await serverContext.close();
    await pool.end();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it('returns 401 when X-User-Id is missing', async () => {
    const response = await serverContext.api('GET', '/conversations');

    assert.equal(response.status, 401);
    assert.equal(response.body.message, 'Unauthorized');
  });

  it('returns 401 when X-User-Id does not match a user', async () => {
    const response = await serverContext.api('GET', '/conversations', {
      userId: 999,
    });

    assert.equal(response.status, 401);
  });

  it('sends a message and creates a conversation', async () => {
    const response = await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 2, content: 'Hello Rahul' },
    });

    assert.equal(response.status, 201);
    assert.ok(response.body.messageId);
    assert.ok(response.body.conversationId);
    assert.ok(response.body.createdAt);
  });

  it('reuses the same conversation for the same user pair', async () => {
    const first = await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 2, content: 'First' },
    });
    const second = await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 2, content: 'Second' },
    });

    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.equal(first.body.conversationId, second.body.conversationId);
  });

  it('rejects self-chat with 400', async () => {
    const response = await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 1, content: 'Hello me' },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.message, 'Cannot message yourself');
  });

  it('rejects empty message content with 400', async () => {
    const response = await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 2, content: '   ' },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.message, 'Message content cannot be empty');
  });

  it('returns 404 when receiver does not exist', async () => {
    const response = await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 999, content: 'Hello' },
    });

    assert.equal(response.status, 404);
    assert.equal(response.body.message, 'Receiver not found');
  });

  it('lists conversations for the authenticated user', async () => {
    await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 2, content: 'Hello Rahul' },
    });

    const response = await serverContext.api('GET', '/conversations', { userId: 1 });

    assert.equal(response.status, 200);
    assert.equal(response.body.conversations.length, 1);
    assert.equal(response.body.conversations[0].otherParticipant.userId, 2);
    assert.equal(response.body.conversations[0].lastMessage.content, 'Hello Rahul');
  });

  it('returns conversation messages newest first', async () => {
    await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 2, content: 'First' },
    });
    await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 2, content: 'Second' },
    });

    const send = await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 2, content: 'Third' },
    });

    const response = await serverContext.api(
      'GET',
      `/conversations/${send.body.conversationId}/messages`,
      { userId: 1 }
    );

    assert.equal(response.status, 200);
    assert.equal(response.body.messages.length, 3);
    assert.equal(response.body.messages[0].content, 'Third');
    assert.equal(response.body.messages[2].content, 'First');
    assert.equal(response.body.hasMore, false);
    assert.equal(response.body.nextCursor, null);
  });

  it('returns 404 when conversation does not exist', async () => {
    const response = await serverContext.api('GET', '/conversations/99999/messages', {
      userId: 1,
    });

    assert.equal(response.status, 404);
    assert.equal(response.body.message, 'Conversation not found');
  });

  it('returns 403 when user is not a participant', async () => {
    const send = await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 2, content: 'Private chat' },
    });

    const response = await serverContext.api(
      'GET',
      `/conversations/${send.body.conversationId}/messages`,
      { userId: 3 }
    );

    assert.equal(response.status, 403);
    assert.equal(response.body.message, 'Forbidden');
  });

  it('keeps pagination stable when a new message arrives between page fetches', async () => {
    const send = await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 2, content: 'seed' },
    });
    const { conversationId } = send.body;

    for (let index = 0; index < 21; index += 1) {
      await serverContext.api('POST', '/messages', {
        userId: 1,
        body: { receiverId: 2, content: `Message ${index}` },
      });
    }

    const pageOne = await serverContext.api(
      'GET',
      `/conversations/${conversationId}/messages?limit=20`,
      { userId: 1 }
    );

    assert.equal(pageOne.status, 200);
    assert.equal(pageOne.body.messages.length, 20);
    assert.equal(pageOne.body.hasMore, true);
    assert.ok(pageOne.body.nextCursor);

    await serverContext.api('POST', '/messages', {
      userId: 1,
      body: { receiverId: 2, content: 'Inserted while paginating' },
    });

    const pageTwo = await serverContext.api(
      'GET',
      `/conversations/${conversationId}/messages?before=${pageOne.body.nextCursor}&limit=20`,
      { userId: 1 }
    );

    assert.equal(pageTwo.status, 200);

    const pageOneIds = new Set(
      pageOne.body.messages.map((message) => message.messageId)
    );
    const pageTwoIds = pageTwo.body.messages.map((message) => message.messageId);

    for (const messageId of pageTwoIds) {
      assert.equal(pageOneIds.has(messageId), false);
    }

    const newestOnPageTwo = pageTwo.body.messages[0]?.messageId;
    const oldestOnPageOne = pageOne.body.messages[pageOne.body.messages.length - 1]
      .messageId;

    if (newestOnPageTwo != null) {
      assert.ok(newestOnPageTwo < oldestOnPageOne);
    }
  });
});
