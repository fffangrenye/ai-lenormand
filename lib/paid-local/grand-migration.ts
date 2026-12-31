// Existing SQLite tables restrict spread to the original eight layouts. Keep
// that column as the legacy family, and prefer the exact layout when supplied.
// A nullable column without a constraint needs no table rewrite or backfill.
export const grandMigration = `
ALTER TABLE paid_readings ADD COLUMN spread_variant TEXT;
INSERT INTO local_schema_versions VALUES(16, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
`;
