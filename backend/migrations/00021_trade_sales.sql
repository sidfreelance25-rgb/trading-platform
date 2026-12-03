-- +goose Up
ALTER TABLE simulator.predictions DROP CONSTRAINT predictions_outcome_check,
 ADD CHECK (outcome IN ('OPEN','WIN','LOSS','REFUND','SOLD')),
 ADD COLUMN parent_id bigint REFERENCES simulator.predictions(id);
CREATE TABLE simulator.sale_quotes (
 trade_id bigint PRIMARY KEY REFERENCES simulator.predictions(id),
 token uuid NOT NULL DEFAULT gen_random_uuid(),
 quoted_at timestamptz NOT NULL, deadline timestamptz NOT NULL,
 price bigint NOT NULL, credit bigint NOT NULL CHECK(credit>=0)
);
-- +goose Down
ALTER TABLE simulator.predictions DROP CONSTRAINT predictions_outcome_check,
 ADD CHECK (outcome IN ('OPEN','WIN','LOSS','REFUND')), DROP COLUMN parent_id;
DROP TABLE simulator.sale_quotes;
