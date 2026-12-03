-- +goose Up
ALTER TABLE simulator.predictions DROP CONSTRAINT predictions_duration_check,
    ADD CONSTRAINT predictions_duration_check CHECK (duration BETWEEN 5 AND 14400);

-- +goose Down
ALTER TABLE simulator.predictions DROP CONSTRAINT predictions_duration_check,
    ADD CONSTRAINT predictions_duration_check CHECK (duration BETWEEN 5 AND 60);
