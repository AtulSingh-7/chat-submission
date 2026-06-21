# Engineering Take-Home Exercise Write-up

### 1. What did you ask the AI to do, and what did you write or decide yourself?
I used the AI to generate boilerplate Express.js routing, basic CRUD SQL queries, and the initial test structures based on my prompts. I made all the architectural and design decisions myself. I decided on the layered architecture (separating controllers, services, and repositories), the relational schema design (enforcing a canonical pair for conversations), the specific database indexes, and the overall pagination strategy. 

### 2. Where did you override, correct, or throw away the AI’s output — and why?
- **Pagination Strategy:** The AI initially suggested standard `OFFSET / LIMIT` pagination. I discarded this because new messages at the top of the history would cause the offset to shift, leading to duplicates or skipped messages when paginating. I forced it to implement cursor-based pagination using the message `id`.
- **Sender Identity:** The AI tried to accept `senderId` from the HTTP request body. I corrected this immediately to strictly extract the `senderId` from the `X-User-Id` authentication header. Accepting it from the body introduces an impersonation vulnerability.
- **Find-or-Create Conversation Logic:** I rewrote the AI's transaction logic for the first message to use `INSERT ... ON CONFLICT DO NOTHING` to properly handle concurrent race conditions without throwing errors.

### 3. The two or three biggest trade-offs you made, and the alternatives you considered
1. **Cursor Pagination on ID vs. Composite Cursor:** I chose to use the monotonic `BIGSERIAL` message `id` as the pagination cursor. The alternative was a composite cursor `(created_at, id)`. While a composite cursor is safer for production at massive scale (handling same-millisecond ties), the `id` cursor is much simpler to implement and test within the exercise's time constraints.
2. **REST Polling vs. WebSockets:** The assignment asks for a backend for direct messaging. While WebSockets are standard for real-time chat, I chose to implement standard REST endpoints. This trade-off allowed me to focus heavily on data modeling, strict authorization, and pagination stability rather than getting bogged down in connection management. 
3. **No Soft Deletes:** I used standard `ON DELETE CASCADE` for relations instead of implementing soft deletes, favoring simplicity and a clean data model over auditing deleted messages.

### 4. What’s missing, or what you’d do with another day?
If I had another day, I would focus on the following:
1. **Real-time Delivery:** Introduce a WebSocket layer to push new messages to connected clients instantly, rather than relying on the client to poll for updates.
2. **Group Chat Expansion:** Update the underlying data model and authorization logic to allow chats with more than two participants, paving the way for full group messaging.
3. **Caching:** Add a caching layer to store frequently accessed data—like a user's conversation list—to reduce database load as the chat history grows.
