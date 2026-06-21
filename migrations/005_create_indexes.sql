CREATE INDEX idx_cp_user ON conversation_participants (user_id);

CREATE INDEX idx_cp_conv_user ON conversation_participants (conversation_id, user_id);

CREATE INDEX idx_msg_conv_id ON messages (conversation_id, id DESC);

CREATE INDEX idx_conv_updated_at ON conversations (updated_at DESC);
