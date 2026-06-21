require('dotenv').config();

const pool = require('../src/db/pool');
const app = require('../src/app');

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

async function request(server, method, path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const text = await response.text();
  const body = text ? JSON.parse(text) : null;

  return { status: response.status, body };
}

async function main() {
  await resetFixtures();

  const server = app.listen(0);
  const baseHeaders = { 'X-User-Id': '1' };

  try {
    const unauthorized = await request(server, 'GET', '/conversations');
    if (unauthorized.status !== 401) {
      throw new Error('Expected 401 without auth header');
    }

    const send = await request(server, 'POST', '/messages', {
      headers: baseHeaders,
      body: { receiverId: 2, content: 'Hello Rahul' },
    });

    if (send.status !== 201 || !send.body.messageId || !send.body.conversationId) {
      throw new Error('Expected successful message send');
    }

    const forbidden = await request(server, 'GET', `/conversations/${send.body.conversationId}/messages`, {
      headers: { 'X-User-Id': '3' },
    });

    if (forbidden.status !== 403) {
      throw new Error('Expected 403 for non-participant');
    }

    const list = await request(server, 'GET', '/conversations', {
      headers: baseHeaders,
    });

    if (list.status !== 200 || list.body.conversations.length !== 1) {
      throw new Error('Expected one conversation in list');
    }

    for (let index = 0; index < 21; index += 1) {
      await request(server, 'POST', '/messages', {
        headers: baseHeaders,
        body: { receiverId: 2, content: `Message ${index}` },
      });
    }

    const pageOne = await request(
      server,
      'GET',
      `/conversations/${send.body.conversationId}/messages?limit=20`,
      { headers: baseHeaders }
    );

    if (pageOne.status !== 200 || !pageOne.body.hasMore) {
      throw new Error('Expected paginated first page with hasMore=true');
    }

    const pageTwo = await request(
      server,
      'GET',
      `/conversations/${send.body.conversationId}/messages?before=${pageOne.body.nextCursor}&limit=20`,
      { headers: baseHeaders }
    );

    const pageOneIds = new Set(pageOne.body.messages.map((message) => message.messageId));
    for (const message of pageTwo.body.messages) {
      if (pageOneIds.has(message.messageId)) {
        throw new Error('Pagination stability failed across HTTP pages');
      }
    }

    console.log('HTTP smoke test passed');
  } finally {
    server.close();
    await pool.end();
  }
}

main().catch(async (error) => {
  console.error(error);
  await pool.end();
  process.exit(1);
});
