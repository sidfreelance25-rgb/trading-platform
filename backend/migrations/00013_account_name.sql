-- +goose Up
ALTER TABLE simulator.accounts ADD COLUMN name varchar(100) NOT NULL DEFAULT '';

-- +goose Down
ALTER TABLE simulator.accounts DROP COLUMN name;
