-- +goose Up
CREATE TABLE simulator.otc_calibration (
    version text PRIMARY KEY,
    start_second bigint NOT NULL
);

-- +goose Down
DROP TABLE simulator.otc_calibration;
