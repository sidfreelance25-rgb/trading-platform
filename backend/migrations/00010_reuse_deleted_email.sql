-- +goose Up
CREATE UNIQUE INDEX accounts_current_email_key ON simulator.accounts (email) WHERE deleted_at IS NULL;
ALTER TABLE simulator.accounts DROP CONSTRAINT accounts_email_key;

-- +goose Down
-- A downgrade requires archived and current emails to be unique again.
ALTER TABLE simulator.accounts ADD CONSTRAINT accounts_email_key UNIQUE (email);
DROP INDEX simulator.accounts_current_email_key;
