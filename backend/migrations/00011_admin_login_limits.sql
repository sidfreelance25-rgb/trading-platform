-- +goose Up
CREATE TABLE simulator.admin_login_limits (
    ip inet PRIMARY KEY,
    failures integer NOT NULL CHECK (failures BETWEEN 1 AND 5),
    expires_at timestamptz NOT NULL
);
CREATE INDEX admin_login_limits_expiry_idx ON simulator.admin_login_limits (expires_at);

-- +goose Down
DROP TABLE simulator.admin_login_limits;
