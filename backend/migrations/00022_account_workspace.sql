-- +goose Up
ALTER TABLE simulator.accounts ADD COLUMN workspace text NOT NULL DEFAULT 'demo'
  CHECK (workspace IN ('demo', 'real'));

-- +goose Down
ALTER TABLE simulator.accounts DROP COLUMN workspace;
