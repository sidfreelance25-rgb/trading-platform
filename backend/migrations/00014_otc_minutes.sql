-- +goose Up
CREATE TABLE simulator.otc_minutes (
    instrument text NOT NULL,
    minute bigint NOT NULL CHECK (minute % 60 = 0),
    prices bigint[] NOT NULL CHECK (cardinality(prices) = 60),
    PRIMARY KEY (instrument, minute)
);
CREATE INDEX otc_minutes_latest ON simulator.otc_minutes (minute DESC);

-- +goose Down
DROP TABLE simulator.otc_minutes;
