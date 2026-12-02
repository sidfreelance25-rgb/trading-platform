-- +goose Up
CREATE TABLE simulator.pending_orders (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 account_id bigint NOT NULL REFERENCES simulator.accounts(id),
 request_key uuid NOT NULL,
 execution_key uuid NOT NULL DEFAULT gen_random_uuid(),
 instrument text NOT NULL, direction text NOT NULL, stake bigint NOT NULL, duration integer NOT NULL,
 mode text NOT NULL CHECK(mode IN ('time','price')), target bigint NOT NULL, rising boolean NOT NULL,
 checked_second bigint NOT NULL, status text NOT NULL DEFAULT 'Pending', reason text NOT NULL DEFAULT '',
 trade_id bigint REFERENCES simulator.predictions(id),
 UNIQUE(account_id,request_key)
);
CREATE INDEX pending_due ON simulator.pending_orders(checked_second,id) WHERE status='Pending';
-- +goose Down
DROP TABLE simulator.pending_orders;
