-- +goose Up
ALTER TABLE simulator.accounts ADD COLUMN suspended boolean NOT NULL DEFAULT false;
ALTER TABLE simulator.sessions ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
CREATE INDEX sessions_account_idx ON simulator.sessions (account_id, expires_at DESC);
CREATE TABLE simulator.customer_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id bigint NOT NULL REFERENCES simulator.accounts(id),
    account_id bigint NOT NULL REFERENCES simulator.accounts(id),
    suspended boolean NOT NULL,
    reason text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE simulator.customer_audit;
DROP INDEX simulator.sessions_account_idx;
ALTER TABLE simulator.sessions DROP COLUMN id;
ALTER TABLE simulator.accounts DROP COLUMN suspended;
