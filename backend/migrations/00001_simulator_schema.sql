-- +goose Up
CREATE SCHEMA simulator;

-- +goose Down
DROP SCHEMA simulator;
