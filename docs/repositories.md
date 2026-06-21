# Repository Layer — SQL and Index Usage

Each repository method maps to a query pattern from `DESIGN.md`. Indexes were chosen to match these access paths.

## UserRepository

### `findById` / `exists`

```sql
SELECT id, name, created_at FROM users WHERE id = $1
```

Uses the primary key on `users.id`.

---

## ConversationRepository

### `findDirectConversation(userAId, userBId)`

Canonicalizes the pair to `(user_low_id, user_high_id)` then:

```sql
SELECT ... FROM conversations
WHERE user_low_id = $1 AND user_high_id = $2
```

**Index:** `conversations_user_pair_unique` — unique btree on `(user_low_id, user_high_id)`.

### `createDirectConversation(userAId, userBId, client)`

```sql
INSERT INTO conversations (user_low_id, user_high_id)
VALUES ($1, $2)
ON CONFLICT (user_low_id, user_high_id) DO UPDATE
  SET updated_at = conversations.updated_at
RETURNING ...
```

**Index:** same unique constraint handles conflict detection and race-safe find-or-create inside a transaction.

The `DO UPDATE` is intentional: it makes `RETURNING` work whether the row was inserted or already existed.

### `touchUpdatedAt(conversationId, client)`

```sql
UPDATE conversations SET updated_at = now() WHERE id = $1
```

Used when a new message is inserted so conversation list sort stays correct.

### `listConversationsForUser(userId)`

```sql
FROM conversation_participants cp
JOIN conversations c ...
JOIN conversation_participants other_cp ...
LEFT JOIN LATERAL (
  SELECT ... FROM messages m
  WHERE m.conversation_id = c.id
  ORDER BY m.id DESC LIMIT 1
) lm ON true
WHERE cp.user_id = $1
ORDER BY c.updated_at DESC
```

| Index | Query step |
|-------|------------|
| `idx_cp_user` on `(user_id)` | Find all conversations for the authenticated user |
| `idx_conv_updated_at` on `(updated_at DESC)` | Sort conversation list by recent activity |
| `idx_msg_conv_id` on `(conversation_id, id DESC)` | Lateral join fetches the latest message per conversation |

---

## ConversationParticipantRepository

### `addParticipant(conversationId, userId, client)`

```sql
INSERT INTO conversation_participants (conversation_id, user_id)
VALUES ($1, $2)
ON CONFLICT DO NOTHING
```

Uses the primary key on `(conversation_id, user_id)`.

### `isParticipant(conversationId, userId, client?)`

```sql
SELECT 1 FROM conversation_participants
WHERE conversation_id = $1 AND user_id = $2
LIMIT 1
```

**Index:** `idx_cp_conv_user` on `(conversation_id, user_id)` — authorization check.

---

## MessageRepository

### `createMessage(conversationId, senderId, content, client)`

```sql
INSERT INTO messages (conversation_id, sender_id, content)
VALUES ($1, $2, $3)
RETURNING ...
```

Uses primary key on `messages.id` for the returned row.

### `getMessagesBeforeCursor(conversationId, beforeMessageId, limit, client?)`

First page (`beforeMessageId` omitted):

```sql
WHERE conversation_id = $1
ORDER BY id DESC
LIMIT $2
```

Next pages:

```sql
WHERE conversation_id = $1 AND id < $2
ORDER BY id DESC
LIMIT $3
```

**Index:** `idx_msg_conv_id` on `(conversation_id, id DESC)` — filters by conversation and walks backward through message ids without a full table scan.

---

## Transaction convention

Methods that accept an optional `client` parameter use the passed `pg` client (inside `BEGIN`/`COMMIT`). Methods without a client use the shared pool. The service layer owns transaction boundaries.
