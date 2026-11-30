-- +goose Up
ALTER TABLE simulator.predictions
    DROP CONSTRAINT predictions_duration_check,
    ADD CONSTRAINT predictions_duration_check CHECK (duration IN (5, 10, 15, 30, 60));

-- +goose Down
-- PostgreSQL rejects a downgrade while shorter contracts exist.
ALTER TABLE simulator.predictions
    DROP CONSTRAINT predictions_duration_check,
    ADD CONSTRAINT predictions_duration_check CHECK (duration IN (15, 30, 60));
