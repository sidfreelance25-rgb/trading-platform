-- +goose Up
ALTER TABLE simulator.accounts ADD COLUMN deleted_at timestamptz;
CREATE TABLE simulator.admin_actions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id bigint NOT NULL REFERENCES simulator.accounts(id),
    account_id bigint NOT NULL REFERENCES simulator.accounts(id),
    action text NOT NULL CHECK (action IN ('CREATE', 'CREDIT', 'DELETE')),
    amount bigint NOT NULL DEFAULT 0,
    reason text NOT NULL,
    request_key uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (account_id, request_key)
);
CREATE INDEX ledger_admin_account_idx ON simulator.ledger (account_id, id DESC);

-- +goose Down
DROP INDEX simulator.ledger_admin_account_idx;
DROP TABLE simulator.admin_actions;
ALTER TABLE simulator.accounts DROP COLUMN deleted_at;
