-- +goose Up
INSERT INTO simulator.instrument_policies (instrument) VALUES
('AUDUSD-OTC'),
('USDCAD-OTC'),
('USDCHF-OTC'),
('NZDUSD-OTC'),
('EURJPY-OTC'),
('EURGBP-OTC');

-- +goose Down
DELETE FROM simulator.instrument_policies WHERE instrument IN ('AUDUSD-OTC', 'USDCAD-OTC', 'USDCHF-OTC', 'NZDUSD-OTC', 'EURJPY-OTC', 'EURGBP-OTC');
