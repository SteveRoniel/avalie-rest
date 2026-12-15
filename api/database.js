const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const databasePath = process.env.DATABASE_PATH
	? path.resolve(process.env.DATABASE_PATH)
	: path.join(__dirname, '..', 'data', 'avaliacoes.sqlite');

fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const database = new DatabaseSync(databasePath);

database.exec(`
	PRAGMA foreign_keys = ON;

	CREATE TABLE IF NOT EXISTS employees (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		pix_key TEXT NOT NULL,
		photo TEXT NOT NULL,
		created_at TEXT NOT NULL DEFAULT (datetime('now'))
	);

	CREATE TABLE IF NOT EXISTS reviews (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
		employee_name TEXT,
		stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
		food_stars INTEGER CHECK (food_stars IS NULL OR food_stars BETWEEN 1 AND 5),
		bathroom_stars INTEGER CHECK (bathroom_stars IS NULL OR bathroom_stars BETWEEN 1 AND 5),
		reception_stars INTEGER CHECK (reception_stars IS NULL OR reception_stars BETWEEN 1 AND 5),
		service_stars INTEGER CHECK (service_stars IS NULL OR service_stars BETWEEN 1 AND 5),
		comment TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL DEFAULT (datetime('now'))
	);

	CREATE TABLE IF NOT EXISTS notifications (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		category TEXT NOT NULL,
		day_pattern TEXT NOT NULL,
		review_count INTEGER NOT NULL,
		dates_json TEXT NOT NULL,
		confirmed_at TEXT,
		created_at TEXT NOT NULL DEFAULT (datetime('now')),
		updated_at TEXT NOT NULL DEFAULT (datetime('now')),
		UNIQUE(category, day_pattern)
	);
`);

const reviewColumns = database.prepare('PRAGMA table_info(reviews)').all();
const employeeIdColumn = reviewColumns.find((column) => column.name === 'employee_id');
const existingReviewColumns = new Set(reviewColumns.map((column) => column.name));
const hasCurrentReviewSchema = [
	'employee_name',
	'food_stars',
	'bathroom_stars',
	'reception_stars',
	'service_stars'
]
	.every((columnName) => reviewColumns.some((column) => column.name === columnName));

if (employeeIdColumn.notnull || !hasCurrentReviewSchema) {
	const categoryColumn = (name) => existingReviewColumns.has(name) ? `r.${name}` : 'NULL';
	const employeeName = existingReviewColumns.has('employee_name')
		? 'COALESCE(r.employee_name, e.name)'
		: 'e.name';
	database.exec(`
		PRAGMA foreign_keys = OFF;
		DROP INDEX IF EXISTS reviews_employee_id_idx;
		DROP INDEX IF EXISTS reviews_created_at_idx;
		ALTER TABLE reviews RENAME TO reviews_legacy;

		CREATE TABLE reviews (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
			employee_name TEXT,
			stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
			food_stars INTEGER CHECK (food_stars IS NULL OR food_stars BETWEEN 1 AND 5),
			bathroom_stars INTEGER CHECK (bathroom_stars IS NULL OR bathroom_stars BETWEEN 1 AND 5),
			reception_stars INTEGER CHECK (reception_stars IS NULL OR reception_stars BETWEEN 1 AND 5),
			service_stars INTEGER CHECK (service_stars IS NULL OR service_stars BETWEEN 1 AND 5),
			comment TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL DEFAULT (datetime('now'))
		);

		INSERT INTO reviews (
			id, employee_id, employee_name, stars, food_stars, bathroom_stars,
			reception_stars, service_stars, comment, created_at
		)
		SELECT r.id, r.employee_id, ${employeeName}, r.stars,
			${categoryColumn('food_stars')}, ${categoryColumn('bathroom_stars')},
			${categoryColumn('reception_stars')}, ${categoryColumn('service_stars')},
			r.comment, r.created_at
		FROM reviews_legacy r
		LEFT JOIN employees e ON e.id = r.employee_id;
		DROP TABLE reviews_legacy;
		PRAGMA foreign_keys = ON;
	`);
}

database.exec(`
	CREATE INDEX IF NOT EXISTS reviews_employee_id_idx ON reviews(employee_id);
	CREATE INDEX IF NOT EXISTS reviews_created_at_idx ON reviews(created_at);
`);

module.exports = database;
