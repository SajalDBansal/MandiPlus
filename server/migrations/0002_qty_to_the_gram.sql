-- Quantities are kept in quintal; voice bills also come in kilo (1.25 kg = 0.0125 qtl).
-- 3 decimals rounded that to 0.013, so an edited bill re-priced itself. 5 decimals = exact to 1 g.
ALTER TABLE bill_items  ALTER COLUMN qty       TYPE numeric(14,5);
ALTER TABLE bills       ALTER COLUMN qty       TYPE numeric(14,5);
ALTER TABLE stock_items ALTER COLUMN stock_qty TYPE numeric(14,5);
