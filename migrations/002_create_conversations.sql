CREATE TABLE conversations (
  id BIGSERIAL PRIMARY KEY,
  user_low_id BIGINT NOT NULL REFERENCES users (id),
  user_high_id BIGINT NOT NULL REFERENCES users (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT conversations_user_pair_unique UNIQUE (user_low_id, user_high_id),
  CONSTRAINT conversations_user_pair_ordered CHECK (user_low_id < user_high_id)
);
