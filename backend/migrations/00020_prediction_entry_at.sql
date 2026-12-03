-- +goose Up
ALTER TABLE simulator.predictions ADD COLUMN entry_at timestamptz;

-- +goose Down
ALTER TABLE simulator.predictions DROP COLUMN entry_at;
