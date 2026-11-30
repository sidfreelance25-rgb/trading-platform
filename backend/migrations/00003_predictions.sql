-- +goose Up
CREATE TABLE simulator.instrument_policies (
    instrument text PRIMARY KEY,
    enabled boolean NOT NULL DEFAULT true,
    payout_bps integer NOT NULL DEFAULT 8000 CHECK (payout_bps BETWEEN 100 AND 9900)
);
INSERT INTO simulator.instrument_policies (instrument) VALUES ('EURUSD'), ('GBPUSD'), ('USDJPY');
CREATE TABLE simulator.predictions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id bigint NOT NULL REFERENCES simulator.accounts(id),
    request_key uuid NOT NULL,
    instrument text NOT NULL REFERENCES simulator.instrument_policies(instrument),
    direction text NOT NULL CHECK (direction IN ('UP', 'DOWN')),
    stake bigint NOT NULL CHECK (stake > 0),
    duration integer NOT NULL CHECK (duration IN (15, 30, 60)),
    payout_bps integer NOT NULL,
    entry bigint NOT NULL,
    entry_second bigint NOT NULL,
    expires_at timestamptz NOT NULL,
    outcome text NOT NULL DEFAULT 'OPEN' CHECK (outcome IN ('OPEN', 'WIN', 'LOSS', 'REFUND')),
    exit bigint,
    exit_second bigint,
    credit bigint NOT NULL DEFAULT 0,
    settled_at timestamptz,
    UNIQUE (account_id, request_key)
);
CREATE INDEX predictions_account_idx ON simulator.predictions (account_id, id DESC);
CREATE INDEX predictions_expiry_idx ON simulator.predictions (expires_at, id) WHERE outcome = 'OPEN';
ALTER TABLE simulator.ledger ADD COLUMN prediction_id bigint REFERENCES simulator.predictions(id);
CREATE UNIQUE INDEX ledger_prediction_kind ON simulator.ledger (prediction_id,kind);
CREATE TABLE simulator.policy_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id bigint NOT NULL REFERENCES simulator.accounts(id),
    instrument text NOT NULL REFERENCES simulator.instrument_policies(instrument),
    old_enabled boolean NOT NULL,
    new_enabled boolean NOT NULL,
    old_payout_bps integer NOT NULL,
    new_payout_bps integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
ALTER TABLE simulator.ledger DROP COLUMN prediction_id;
DROP TABLE simulator.policy_audit, simulator.predictions, simulator.instrument_policies;
