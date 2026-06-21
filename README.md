# Direct Messaging Backend

One-to-one direct messaging REST API built with Node.js, Express, and PostgreSQL.

Supports sending messages, listing conversations, and cursor-paginated message history with membership-based authorization.

For full design decisions, see [DESIGN.md](./DESIGN.md).

---

## Tech Stack

| Layer | Choice |
|-------|--------|
| Runtime | Node.js 18+ |
| HTTP | Express |
| Database | PostgreSQL |
| Migrations | Raw SQL + `scripts/migrate.js` |
| Tests | Node built-in test runner |

---

## Prerequisites

- Node.js 18 or later
- PostgreSQL

---

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Default values:

```env
PORT=3000
DATABASE_URL=postgres://postgres:postgres@localhost:5432/direct_messaging
```

### 3. Create the database

```bash
createdb direct_messaging
```

### 4. Run migrations

```bash
npm run migrate
```

### 5. Seed users (manual testing)

Migrations do not seed users. Insert a few rows for local testing:

```sql
INSERT INTO users (name) VALUES ('Atul'), ('Rahul'), ('Sam');
```

Integration tests seed their own fixture data automatically.

### 6. Start the server

```bash
npm start
```

Development with auto-reload:

```bash
npm run dev
```

Health check:

```bash
curl http://localhost:3000/health
```

---

## Running Tests

Requires PostgreSQL running and migrations applied.

```bash
npm test
```

Tests run against the configured `DATABASE_URL`, reset data before each case, and exercise the full HTTP stack.

---

## Authentication

This project uses a **take-home stub**, not production auth.

Every authenticated request must include:

```http
X-User-Id: 1
```

The middleware validates that the header is a positive integer and that the user exists. The sender is always taken from this header — **`senderId` is never accepted from the request body**.

| Condition | Response |
|-----------|----------|
| Header missing or invalid | `401 Unauthorized` |
| User not found | `401 Unauthorized` |

---

## API Endpoints

### Send message

```http
POST /messages
X-User-Id: 1
Content-Type: application/json

{
  "receiverId": 2,
  "content": "Hello Rahul"
}
```

**201 Created**

```json
{
  "messageId": 101,
  "conversationId": 10,
  "createdAt": "2026-06-20T12:00:00.000Z"
}
```

The backend find-or-creates the 1:1 conversation between sender and receiver. Subsequent messages to the same user reuse the same conversation.

### List conversations

```http
GET /conversations
X-User-Id: 1
```

**200 OK**

```json
{
  "conversations": [
    {
      "conversationId": 10,
      "otherParticipant": {
        "userId": 2,
        "name": "Rahul"
      },
      "lastMessage": {
        "messageId": 101,
        "content": "Hello Rahul",
        "senderId": 1,
        "createdAt": "2026-06-20T12:00:00.000Z"
      },
      "updatedAt": "2026-06-20T12:00:00.000Z"
    }
  ]
}
```

Sorted by most recent activity (`conversations.updated_at DESC`).

### Get conversation messages

```http
GET /conversations/10/messages?before=81&limit=20
X-User-Id: 1
```

| Query param | Default | Max | Description |
|-------------|---------|-----|-------------|
| `before` | omitted | — | Message id cursor; returns messages with `id < before` |
| `limit` | 20 | 100 | Page size |

**200 OK**

```json
{
  "messages": [
    {
      "messageId": 80,
      "senderId": 2,
      "content": "Hi",
      "createdAt": "2026-06-20T11:00:00.000Z"
    }
  ],
  "nextCursor": 60,
  "hasMore": true
}
```

Messages are returned **newest first**. Omit `before` for the first page; pass `nextCursor` as `before` for older pages.

---

## Error Responses

All errors use a simple shape:

```json
{ "message": "Forbidden" }
```

| Status | When |
|--------|------|
| `400` | Validation failure (self-chat, empty content, invalid params) |
| `401` | Missing or invalid authentication |
| `403` | Authenticated user is not a conversation participant |
| `404` | User or conversation not found |
| `500` | Unexpected server error |

### 404 vs 403

For `GET /conversations/:id/messages`:

- **404** — conversation id does not exist
- **403** — conversation exists, but the authenticated user is not a participant

This keeps resource existence separate from access control.

---

## Architecture

```
Client
  │
  ▼
Express
  ├── Auth middleware
  ├── Controllers      (HTTP parsing, status codes)
  ├── Services         (validation, authorization, transactions)
  └── Repositories     (SQL only)
        │
        ▼
   PostgreSQL
```

Business rules live in the **service layer**, not controllers or repositories.

---

## Data Model

```
User ──< ConversationParticipant >── Conversation ──< Message
```

| Entity | Purpose |
|--------|---------|
| `users` | Registered users |
| `conversations` | 1:1 chat container; canonical pair via `user_low_id` / `user_high_id` |
| `conversation_participants` | Membership for authorization |
| `messages` | Message content and sender |

1:1 uniqueness is enforced with:

```sql
UNIQUE (user_low_id, user_high_id)
CHECK (user_low_id < user_high_id)
```

Concurrent first messages between the same two users are handled safely with `INSERT ... ON CONFLICT` inside a transaction.

---

## Pagination

History uses **cursor pagination** on monotonic message ids, not offset pagination.

Why: when new messages arrive at the head of a chat, offset pages shift and produce duplicates or skipped rows. Cursor pagination anchored to message ids stays stable.

Implementation detail: the service fetches **`limit + 1`** rows to determine `hasMore` without ambiguity.

Example flow:

1. Page 1 returns messages `100 … 81`, `nextCursor: 81`
2. A new message arrives (`101`)
3. Page 2 with `before=81` still returns `80 … 61` — no duplicates, no skips

For production at very large scale, a composite cursor `(created_at, id)` could handle same-millisecond ties more formally. For this assessment, monotonic `BIGSERIAL` ids are sufficient.

---

## Database Indexes

Indexes were chosen based on query patterns, not tables alone:

| Index | Query pattern |
|-------|---------------|
| `conversation_participants(user_id)` | List conversations for a user |
| `conversation_participants(conversation_id, user_id)` | Authorization: is user a participant? |
| `messages(conversation_id, id DESC)` | Paginated message history |
| `conversations(updated_at DESC)` | Sort conversation list by recent activity |

See [docs/repositories.md](./docs/repositories.md) for the SQL behind each repository method.

---

## Project Structure

```
├── migrations/           SQL schema migrations
├── scripts/
│   └── migrate.js        Migration runner
├── src/
│   ├── controllers/      HTTP handlers
│   ├── services/         Business logic
│   ├── repositories/     Database access
│   ├── middleware/       Auth, error handling
│   ├── routes/           Route definitions
│   └── db/               PostgreSQL pool
├── tests/
│   ├── helpers/          Test utilities
│   └── integration/      HTTP integration tests
├── DESIGN.md             Design document
└── README.md
```

---

## Example curl Commands

Send a message:

```bash
curl -X POST http://localhost:3000/messages \
  -H "Content-Type: application/json" \
  -H "X-User-Id: 1" \
  -d '{"receiverId": 2, "content": "Hello Rahul"}'
```

List conversations:

```bash
curl http://localhost:3000/conversations \
  -H "X-User-Id: 1"
```

Fetch message history:

```bash
curl "http://localhost:3000/conversations/1/messages?limit=20" \
  -H "X-User-Id: 1"
```

---

## Intentionally Out of Scope

- WebSockets / real-time delivery
- Redis / Kafka
- Group chat (schema supports extension via `conversation_participants`)
- Read receipts, typing indicators, attachments
- Message edit / delete
- Production auth (JWT / OAuth)

---

## Future Improvements

If given another day:

1. **WebSockets** for real-time message delivery
2. **Read receipts** via a `message_reads` table
3. **Group chat** by relaxing the two-participant rule
4. **Denormalized last message** (`last_message_id` on `conversations`) or Redis caching if `GET /conversations` becomes slow
5. **Composite pagination cursor** `(created_at, id)` for production-scale tie handling

---

## License

Private take-home assessment project.
