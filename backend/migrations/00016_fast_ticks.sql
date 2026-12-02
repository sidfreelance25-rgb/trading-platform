-- +goose Up
CREATE TABLE simulator.otc_fast_minutes (
    instrument text NOT NULL,
    minute bigint NOT NULL CHECK (minute % 60 = 0),
    prices bigint[] NOT NULL CHECK (cardinality(prices) = 60),
    fine double precision[] NOT NULL CHECK (cardinality(fine) = 600),
    PRIMARY KEY (instrument, minute)
);
CREATE INDEX otc_fast_minutes_latest ON simulator.otc_fast_minutes (minute DESC);

-- +goose Down
DROP TABLE simulator.otc_fast_minutes;
