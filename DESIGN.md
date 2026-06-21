# Direct Messaging Backend — Design Document

One-to-one direct messaging API backed by PostgreSQL. This document is the source of truth for implementation.

---

## 1. Scope

### In scope

| Capability | Description |
|------------|-------------|
| Send message | Create conversation on first message between two users; append to existing conversation thereafter |
| List conversations | Return conversations for the authenticated user, ordered by most recent activity |
| Fetch history | Cursor-paginated message history for a conversation |
| Authorization | Membership-based access enforced in the service layer |
| Validation | No self-chat, no empty messages |

### Out of scope (v1)

- Redis, Kafka, WebSockets, push notifications
- Group chat (schema should not block a future extension)
- Read receipts, typing indicators, presence
- Message edit/delete, attachments
- Production auth (JWT/OAuth) — stub header only for take-home

---

## 2. Architecture

```
Client
  │
  │  HTTP (REST)
  ▼
Express
  │
  ├── Auth middleware     → reads X-User-Id, attaches req.userId
  ├── Controllers         → HTTP parsing, status codes, no business rules
  ├── Services            → authorization, validation, orchestration, transactions
  └── Repositories        → SQL only, no auth logic
        │
        ▼
   PostgreSQL
```

**Monolith.** Single Node.js process, single PostgreSQL database. No cache, no message queue, no real-time layer.

**Layering rules:**

- Controllers translate HTTP ↔ service calls; they do not query the database directly.
- Services own authorization, validation, and transaction boundaries.
- Repositories execute parameterized SQL; they assume the caller already authorized.

---

## 3. Tech Stack

| Layer | Choice |
|-------|--------|
| Runtime | Node.js |
| HTTP | Express |
| Database | PostgreSQL |
| Migrations | Raw SQL files + Node migrate script |
| Tests | Node test runner + integration tests against Postgres (implementation phase) |

---

## 4. Authentication

Take-home stub. **Not production-ready.**

### Mechanism

Every authenticated request includes:

```http
X-User-Id: <integer>
```

Middleware:

1. Read `X-User-Id` header.
2. Parse as positive integer.
3. Verify user exists in `users` table.
4. Attach `req.userId` for downstream handlers.

### Missing or invalid auth

| Condition | Status |
|-----------|--------|
| Header absent | `401 Unauthorized` |
| Non-integer or ≤ 0 | `401 Unauthorized` |
| User id not found | `401 Unauthorized` |

### Critical rule: sender identity

**`senderId` never comes from the request body.** The sender is always `req.userId`. Accepting `senderId` from the client would allow impersonation.

---

## 5. Data Model

### Entity relationship

```
User ──┬──< ConversationParticipant >── Conversation ──< Message
       │                                      │
       └──────── user_low_id / user_high_id ──┘ (1:1 pair uniqueness)
```

### User

| Column | Type | Notes |
|--------|------|-------|
| `id` | BIGSERIAL PK | |
| `name` | VARCHAR NOT NULL | Display name |
| `created_at` | TIMESTAMPTZ NOT NULL DEFAULT now() | |

### Conversation

Stores the canonical 1:1 pair and supports fast find-or-create.

| Column | Type | Notes |
|--------|------|-------|
| `id` | BIGSERIAL PK | |
| `user_low_id` | BIGINT NOT NULL FK → users(id) | `MIN(userA, userB)` |
| `user_high_id` | BIGINT NOT NULL FK → users(id) | `MAX(userA, userB)` |
| `created_at` | TIMESTAMPTZ NOT NULL DEFAULT now() | |
| `updated_at` | TIMESTAMPTZ NOT NULL DEFAULT now() | Bumped on each new message; used for conversation list sort |

**Constraints:**

```sql
UNIQUE (user_low_id, user_high_id)
CHECK (user_low_id < user_high_id)
```

The `CHECK` rejects self-pairs at the database level. Application validation also rejects self-chat before insert.

**Pair canonicalization:** For users A and B, always store `(user_low_id, user_high_id) = (min(A,B), max(A,B))`.

### ConversationParticipant

Maps users to conversations. Used for authorization and future group-chat extension.

| Column | Type | Notes |
|--------|------|-------|
| `conversation_id` | BIGINT NOT NULL FK → conversations(id) ON DELETE CASCADE | |
| `user_id` | BIGINT NOT NULL FK → users(id) | |
| `joined_at` | TIMESTAMPTZ NOT NULL DEFAULT now() | |

**Constraints:**

```sql
PRIMARY KEY (conversation_id, user_id)
```

Exactly two participant rows per 1:1 conversation (enforced in application on create).

### Message

| Column | Type | Notes |
|--------|------|-------|
| `id` | BIGSERIAL PK | Monotonic; used as pagination cursor |
| `conversation_id` | BIGINT NOT NULL FK → conversations(id) ON DELETE CASCADE | |
| `sender_id` | BIGINT NOT NULL FK → users(id) | Must equal authenticated user at insert time |
| `content` | TEXT NOT NULL | Plain text only in v1 |
| `created_at` | TIMESTAMPTZ NOT NULL DEFAULT now() | |

### Indexes

```sql
-- List conversations for a user (via participant lookup)
CREATE INDEX idx_cp_user ON conversation_participants (user_id);

-- Authorization: is user a participant of this conversation?
CREATE INDEX idx_cp_conv_user ON conversation_participants (conversation_id, user_id);

-- Paginated history: newest first, cursor on id
CREATE INDEX idx_msg_conv_id ON messages (conversation_id, id DESC);

-- Conversation list sort by recent activity
CREATE INDEX idx_conv_updated_at ON conversations (updated_at DESC);
```

---

## 6. Conversation Uniqueness & First Message

### Problem

Without a pair constraint, concurrent first messages between the same two users can create duplicate conversations.

### Solution

1. Canonicalize `(user_low_id, user_high_id)` before insert.
2. Rely on `UNIQUE (user_low_id, user_high_id)`.
3. Use `INSERT ... ON CONFLICT DO NOTHING` (or `DO UPDATE` returning id) inside a transaction, then fetch conversation id.
4. Insert participants and message in the same transaction.

### First-message flow (single transaction)

```
BEGIN

  canonicalize pair (low, high) from (senderId, receiverId)

  INSERT INTO conversations (user_low_id, user_high_id)
  VALUES (low, high)
  ON CONFLICT (user_low_id, user_high_id) DO NOTHING

  SELECT id FROM conversations WHERE user_low_id = low AND user_high_id = high

  INSERT INTO conversation_participants (conversation_id, user_id)
  VALUES (conv_id, sender), (conv_id, receiver)
  ON CONFLICT DO NOTHING

  INSERT INTO messages (conversation_id, sender_id, content)
  VALUES (conv_id, senderId, content)
  RETURNING id, created_at

  UPDATE conversations SET updated_at = now() WHERE id = conv_id

COMMIT
```

If any step fails, roll back entirely. No orphaned conversations without messages.

### Follow-up messages

Same request shape as the first message. Always:

```json
{ "receiverId": 2, "content": "Hello again" }
```

The backend resolves the conversation via canonical pair every time. One code path, less validation, fewer tests. For 1:1 messaging this is sufficient.

---

## 7. API Endpoints

Base path: `/` (or `/api` — pick one at implementation and stay consistent).

### 7.1 Send message

```http
POST /messages
X-User-Id: 1
Content-Type: application/json
```

**Request body:**

```json
{ "receiverId": 2, "content": "Hello" }
```

| Field | Required | Notes |
|-------|----------|-------|
| `receiverId` | Yes | Other user in the 1:1 chat; backend find-or-creates conversation |
| `content` | Yes | Non-empty after trim; max 4000 characters |

**Success:** `201 Created`

```json
{
  "messageId": 101,
  "conversationId": 10,
  "createdAt": "2026-06-20T12:00:00.000Z"
}
```

**Errors:**

| Condition | Status |
|-----------|--------|
| Missing auth | `401` |
| Missing `receiverId` or `content` | `400` |
| receiverId === authenticated user (self-chat) | `400` |
| receiverId not found | `404` |
| Empty/whitespace content | `400` |
| Content too long | `400` |

### 7.2 List conversations

```http
GET /conversations
X-User-Id: 1
```

Returns conversations where the authenticated user is a participant, sorted by `conversations.updated_at DESC`.

**Success:** `200 OK`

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
        "content": "Hello",
        "senderId": 1,
        "createdAt": "2026-06-20T12:00:00.000Z"
      },
      "updatedAt": "2026-06-20T12:00:00.000Z"
    }
  ]
}
```

**Implementation note:** `lastMessage` comes from a join/subquery on the latest message per conversation. Do not over-engineer this for v1. If the endpoint becomes slow at scale, discuss denormalizing `last_message_id` / `last_message_at` or caching the list in Redis as a future optimization.

**Errors:**

| Condition | Status |
|-----------|--------|
| Missing auth | `401` |

No `GET /users/:id/conversations` — identity comes from auth; exposing another user's id in the path is an IDOR risk.

### 7.3 Get conversation messages (paginated history)

```http
GET /conversations/:id/messages?before=81&limit=20
X-User-Id: 1
```

| Query param | Default | Max | Notes |
|-------------|---------|-----|-------|
| `before` | omitted = first page | — | Message id cursor; return messages with `id < before` |
| `limit` | 20 | 100 | Page size |

**Sort order:** Newest first (`ORDER BY id DESC`).

**First page:** Omit `before`. Return the N most recent messages.

**Next page:** Pass `nextCursor` from the previous response as `before`.

**Success:** `200 OK`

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

| Field | Notes |
|-------|-------|
| `nextCursor` | Id of the oldest message in this page; pass as `before` for the next page. `null` when exhausted. |
| `hasMore` | `true` if another page exists |

**Errors:**

| Condition | Status |
|-----------|--------|
| Missing auth | `401` |
| Not a participant | `403` |
| Conversation not found | `404` |
| Invalid `before` or `limit` | `400` |

---

## 8. Authorization

All checks live in the **service layer**, not controllers or repositories.

| Operation | Check |
|-----------|-------|
| Send message | Receiver exists; receiver ≠ sender; resolve or create conversation; `sender_id` = authenticated user |
| List conversations | Implicit — query scoped to `req.userId` via participant join |
| Get messages | Authenticated user is a participant of `:id` |

**403 vs 404:** Use `403 Forbidden` when the conversation exists but the user is not a participant. Use `404` when the conversation id does not exist. Document this choice in the README.

---

## 9. Pagination

### Why cursor, not offset

New messages arrive at the head of the timeline. Offset pagination causes duplicates and skips when the dataset shifts between page fetches. The assignment requires stable history pagination.

### Cursor choice: message id

Use monotonic `message.id` as the cursor:

```sql
WHERE conversation_id = $1
  AND ($2::bigint IS NULL OR id < $2)
ORDER BY id DESC
LIMIT $3
```

**Trade-off (document in write-up):** Composite cursor `(created_at, id)` handles same-millisecond ties more formally. For this assessment, BIGSERIAL `id` is monotonic and sufficient. Production systems at scale may adopt a composite cursor.

### Stability test (required)

1. Fetch page 1 (`limit=20`, no cursor).
2. Insert a new message into the same conversation.
3. Fetch page 2 using `nextCursor` from page 1.
4. Assert: no duplicate messages, no skipped messages across pages.

---

## 10. Validation

| Rule | Where | Response |
|------|-------|----------|
| `content` present | Service | `400` |
| `content.trim().length > 0` | Service | `400` |
| `content.length <= MAX` (e.g. 4000) | Service | `400` |
| `receiverId !== req.userId` | Service | `400` |
| `receiverId` present and valid integer | Service | `400` |
| `limit` in range 1–100 | Service | `400` |

---

## 11. Error Responses

Minimal shape — no enterprise error framework:

```json
{ "message": "Forbidden" }
```

| Status | When |
|--------|------|
| `400` | Validation failure |
| `401` | Missing or invalid auth |
| `403` | Authenticated but not a participant |
| `404` | User or conversation not found |
| `500` | Unexpected server error |

---

## 12. Testing Strategy

### Must-have integration tests

| Test | Asserts |
|------|---------|
| Send message (happy path) | `201`, message persisted, conversation created |
| Send to existing pair | Reuses same `conversationId`, no duplicate conversation |
| Fetch history (happy path) | Correct order, correct messages |
| Unauthorized fetch | Non-participant gets `403` |
| Pagination stability | Page 1 → insert → page 2 has no dupes/skips |
| Self-chat | `400` |
| Empty message | `400` |
| Missing auth | `401` |

### Test setup

- Run against a real PostgreSQL instance (Docker or local).
- Reset database between tests or use transactions rolled back per test.

---

## 13. Project Structure (planned)

```
/
├── DESIGN.md
├── README.md
├── package.json
├── migrations/
├── src/
│   ├── app.js
│   ├── server.js
│   ├── middleware/
│   │   └── auth.js
│   ├── controllers/
│   │   ├── messagesController.js
│   │   └── conversationsController.js
│   ├── services/
│   │   ├── messageService.js
│   │   └── conversationService.js
│   ├── repositories/
│   │   ├── userRepository.js
│   │   ├── conversationRepository.js
│   │   └── messageRepository.js
│   └── db/
│       └── pool.js
└── tests/
    └── integration/
```

Exact filenames may adjust at implementation. Layer boundaries must not.

---

## 14. Trade-offs & Write-up Talking Points

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Architecture | Monolith | Fast to build, easy to extend live in round 2 |
| Real-time | REST only | Assignment scope; WebSockets listed as future work |
| Auth | `X-User-Id` stub | Focus on authorization patterns, not JWT plumbing |
| Conversation uniqueness | `user_low_id` + `user_high_id` UNIQUE | Race-safe find-or-create with `ON CONFLICT` |
| Participants table | Kept alongside pair columns | Authorization queries; future group chat |
| Pagination cursor | Message `id` | Simple, stable, easy to explain; composite cursor noted as production upgrade |
| List endpoint | `GET /conversations` | No user id in path; avoids IDOR |
| Sender identity | From auth header only | Prevents impersonation |

### Future extensions (round 2 / write-up "another day")

- WebSockets for real-time delivery
- Read receipts (`message_reads` table)
- Group chat (drop pair columns, relax two-participant rule)
- Redis for conversation-list caching
- Composite pagination cursor `(created_at, id)`
- Denormalized `last_message_id` on `conversations`

---

## 15. Open Items for Implementation

These do not block design approval but must be decided when scaffolding:

| Item | Decision |
|------|----------|
| Migration tool | Raw SQL + `scripts/migrate.js` |
| Test runner | Node test runner (implementation phase) |
| `MAX_CONTENT_LENGTH` | 4000 characters |
| API base path | `/` |
| Seed data | Optional seed script (implementation phase) |

---

## 16. Decision Log

| Date | Decision |
|------|----------|
| 2026-06-20 | Stack: Node.js, Express, PostgreSQL |
| 2026-06-20 | Auth: `X-User-Id` header; sender never from body |
| 2026-06-20 | Endpoints: `POST /messages`, `GET /conversations`, `GET /conversations/:id/messages` |
| 2026-06-20 | Pagination: cursor = message id |
| 2026-06-20 | Authorization: service layer |
| 2026-06-20 | First message: single DB transaction |
| 2026-06-20 | Validation: no self-chat, no empty messages |
| 2026-06-20 | Uniqueness: canonical pair `user_low_id` + `user_high_id` with UNIQUE constraint |
| 2026-06-20 | Out of scope v1: Redis, Kafka, WebSockets, group chat |
| 2026-06-20 | Send message: always `{ receiverId, content }` — no dual-path with `conversationId` |

---

*Next step: implement service logic, integration tests (including pagination stability), README/write-up.*
