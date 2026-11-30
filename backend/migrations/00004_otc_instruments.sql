-- +goose Up
INSERT INTO simulator.instrument_policies (instrument, enabled, payout_bps)
SELECT instrument || '-OTC', enabled, payout_bps
FROM simulator.instrument_policies
WHERE instrument IN ('EURUSD', 'GBPUSD', 'USDJPY');

UPDATE simulator.instrument_policies
SET enabled = false
WHERE instrument IN ('EURUSD', 'GBPUSD', 'USDJPY');

-- +goose Down
UPDATE simulator.instrument_policies AS legacy
SET enabled = otc.enabled
FROM simulator.instrument_policies AS otc
WHERE legacy.instrument IN ('EURUSD', 'GBPUSD', 'USDJPY')
  AND otc.instrument = legacy.instrument || '-OTC';

-- Existing predictions and audit entries prevent removing a market in use.
DELETE FROM simulator.instrument_policies
WHERE instrument IN ('EURUSD-OTC', 'GBPUSD-OTC', 'USDJPY-OTC');
