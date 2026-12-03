-- +goose Up
CREATE INDEX predictions_entry_second_idx ON simulator.predictions (entry_second);
CREATE INDEX ledger_opening_created_idx ON simulator.ledger (created_at) WHERE kind = 'OPENING';

-- +goose Down
DROP INDEX simulator.ledger_opening_created_idx;
DROP INDEX simulator.predictions_entry_second_idx;
