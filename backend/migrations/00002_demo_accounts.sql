-- +goose Up
CREATE TABLE simulator.accounts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text UNIQUE NOT NULL,
    password_hash text NOT NULL,
    role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
    balance bigint NOT NULL CHECK (balance >= 0),
    version bigint NOT NULL DEFAULT 1
);
CREATE TABLE simulator.sessions (
    token_hash bytea PRIMARY KEY,
    account_id bigint NOT NULL REFERENCES simulator.accounts(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expiry_idx ON simulator.sessions (expires_at);
CREATE TABLE simulator.ledger (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id bigint NOT NULL REFERENCES simulator.accounts(id),
    version bigint NOT NULL,
    kind text NOT NULL,
    delta bigint NOT NULL,
    balance bigint NOT NULL CHECK (balance >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (account_id, version)
);

-- +goose Down
DROP TABLE simulator.ledger, simulator.sessions, simulator.accounts;
