const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'avalie-rest-test-'));
const previousDatabasePath = process.env.DATABASE_PATH;
const previousAdminUsername = process.env.ADMIN_USERNAME;
const previousAdminPassword = process.env.ADMIN_PASSWORD;
const previousNodeEnv = process.env.NODE_ENV;
const previousCookieSecure = process.env.COOKIE_SECURE;
const previousTrustProxy = process.env.TRUST_PROXY;
process.env.DATABASE_PATH = path.join(testDirectory, 'test.sqlite');
process.env.ADMIN_USERNAME = 'test-admin';
process.env.ADMIN_PASSWORD = 'test-admin-password-with-more-than-16-characters';
process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';
process.env.TRUST_PROXY = '';
const app = require('../index');
const database = require('../api/database');

test.after(() => {
	database.close();
	fs.rmSync(testDirectory, { recursive: true, force: true });
	if (previousDatabasePath === undefined) delete process.env.DATABASE_PATH;
	else process.env.DATABASE_PATH = previousDatabasePath;
	if (previousAdminUsername === undefined) delete process.env.ADMIN_USERNAME;
	else process.env.ADMIN_USERNAME = previousAdminUsername;
	if (previousAdminPassword === undefined) delete process.env.ADMIN_PASSWORD;
	else process.env.ADMIN_PASSWORD = previousAdminPassword;
	if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
	else process.env.NODE_ENV = previousNodeEnv;
	if (previousCookieSecure === undefined) delete process.env.COOKIE_SECURE;
	else process.env.COOKIE_SECURE = previousCookieSecure;
	if (previousTrustProxy === undefined) delete process.env.TRUST_PROXY;
	else process.env.TRUST_PROXY = previousTrustProxy;
});

function get(server, path) {
	const { port } = server.address();

	return new Promise((resolve, reject) => {
		const request = http.get({ hostname: '127.0.0.1', port, path }, (response) => {
			let body = '';
			response.setEncoding('utf8');
			response.on('data', (chunk) => {
				body += chunk;
			});
			response.on('end', () => {
				resolve({ statusCode: response.statusCode, body });
			});
		});

		request.on('error', reject);
	});
}

function request(server, path, options = {}) {
	const { port } = server.address();
	const body = options.body || '';

	return new Promise((resolve, reject) => {
		const request = http.request({
			hostname: '127.0.0.1',
			port,
			path,
			method: options.method || 'GET',
			headers: {
				...(options.headers || {}),
				...(body ? { 'Content-Length': Buffer.byteLength(body) } : {})
			}
		}, (response) => {
			let responseBody = '';
			response.setEncoding('utf8');
			response.on('data', (chunk) => {
				responseBody += chunk;
			});
			response.on('end', () => {
				resolve({ statusCode: response.statusCode, body: responseBody, headers: response.headers });
			});
		});

		request.on('error', reject);
		if (body) request.write(body);
		request.end();
	});
}

test('general routes return the expected health and not-found statuses', async () => {
	const server = await new Promise((resolve) => {
		const listener = app.listen(0, () => resolve(listener));
	});

	try {
		app.locals.isReady = false;
		assert.equal((await get(server, '/api/health')).statusCode, 202);

		app.locals.isReady = true;
		assert.equal((await get(server, '/api/health')).statusCode, 200);
		assert.equal((await get(server, '/unknown')).statusCode, 404);
		assert.equal((await get(server, '/api/')).statusCode, 200);
	} finally {
		await new Promise((resolve, reject) => {
			server.close((error) => {
				if (error) {
					reject(error);
					return;
				}
				resolve();
			});
		});
	}
});

test('public reviews require an overall rating and support optional details', async () => {
	const server = await new Promise((resolve) => {
		const listener = app.listen(0, () => resolve(listener));
	});
	let cookie;
	let employeeId;

	try {
		const unauthorized = await request(server, '/api/admin/employees');
		assert.equal(unauthorized.statusCode, 401);
		assert.deepEqual(JSON.parse((await request(server, '/api/admin/session')).body), { authenticated: false });

		const login = await request(server, '/api/admin/login', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				username: process.env.ADMIN_USERNAME,
				password: process.env.ADMIN_PASSWORD
			})
		});
		assert.equal(login.statusCode, 200);
		assert.match(login.headers['set-cookie'][0], /Max-Age=86400/);
		assert.match(login.headers['set-cookie'][0], /HttpOnly/);
		assert.match(login.headers['set-cookie'][0], /SameSite=Strict/);
		cookie = login.headers['set-cookie'][0].split(';')[0];

		process.env.NODE_ENV = 'production';
		const insecureLogin = await request(server, '/api/admin/login', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' },
			body: JSON.stringify({
				username: process.env.ADMIN_USERNAME,
				password: process.env.ADMIN_PASSWORD
			})
		});
		assert.equal(insecureLogin.statusCode, 403);
		app.set('trust proxy', true);
		const proxiedLogin = await request(server, '/api/admin/login', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' },
			body: JSON.stringify({
				username: process.env.ADMIN_USERNAME,
				password: process.env.ADMIN_PASSWORD
			})
		});
		assert.equal(proxiedLogin.statusCode, 200);
		assert.match(proxiedLogin.headers['set-cookie'][0], /; Secure/);
		app.set('trust proxy', false);
		process.env.NODE_ENV = 'test';

		const createEmployee = await request(server, '/api/admin/employees', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Cookie: cookie },
			body: JSON.stringify({
				name: 'Funcionário de teste',
				pixKey: 'teste@example.com',
				photo: 'data:image/png;base64,aGVsbG8='
			})
		});
		assert.equal(createEmployee.statusCode, 201);
		employeeId = JSON.parse(createEmployee.body).id;

		const publicEmployees = await request(server, '/api/public/employees');
		const { employees } = JSON.parse(publicEmployees.body);
		assert.equal(employees.some((employee) => employee.id === employeeId), true);
		assert.equal(Object.hasOwn(employees.find((employee) => employee.id === employeeId), 'pixKey'), false);

		const invalidReview = await request(server, '/api/public/reviews', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ employeeId, stars: 0 })
		});
		assert.equal(invalidReview.statusCode, 400);
		const invalidCategoryRating = await request(server, '/api/public/reviews', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ employeeId, stars: 4, foodStars: 6 })
		});
		assert.equal(invalidCategoryRating.statusCode, 400);

		const validReview = await request(server, '/api/public/reviews', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				employeeId,
				stars: 5,
				foodStars: 4,
				bathroomStars: 3,
				receptionStars: 5,
				serviceStars: 4,
				comment: 'Ótimo atendimento'
			})
		});
		assert.equal(validReview.statusCode, 201);
		const { tip } = JSON.parse(validReview.body);
		assert.equal(tip.employeeName, 'Funcionário de teste');
		assert.match(tip.pixCode, /^000201010211/);
		assert.match(tip.qrCodeDataUrl, /^data:image\/png;base64,/);

		const deletion = await request(server, `/api/admin/employees/${employeeId}`, {
			method: 'DELETE',
			headers: { Cookie: cookie }
		});
		assert.equal(deletion.statusCode, 204);
		employeeId = undefined;

		const reviews = await request(server, '/api/admin/reviews', { headers: { Cookie: cookie } });
		const savedReview = JSON.parse(reviews.body).reviews.find((review) => review.comment === 'Ótimo atendimento');
		assert.equal(savedReview.foodStars, 4);
		assert.equal(savedReview.bathroomStars, 3);
		assert.equal(savedReview.receptionStars, 5);
		assert.equal(savedReview.serviceStars, 4);
		assert.equal(savedReview.employeeName, 'Funcionário de teste');

		const noAttendantReview = await request(server, '/api/public/reviews', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ employeeId: null, stars: 3 })
		});
		assert.equal(noAttendantReview.statusCode, 201);
		assert.equal(JSON.parse(noAttendantReview.body).tip, null);

		for (let index = 0; index < 3; index += 1) {
			const complaint = await request(server, '/api/public/reviews', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					employeeId: null,
					stars: 2,
					bathroomStars: 1,
					comment: `Reclamação de teste ${index}`
				})
			});
			assert.equal(complaint.statusCode, 201);
		}

		const filteredReviews = await request(
			server,
			'/api/admin/reviews?rating=bad&comments=with&employeeId=unassigned'
				+ `&startDate=${String(new Date().getUTCDate()).padStart(2, '0')}/${String(new Date().getUTCMonth() + 1).padStart(2, '0')}`
				+ `&endDate=${String(new Date().getUTCDate()).padStart(2, '0')}/${String(new Date().getUTCMonth() + 1).padStart(2, '0')}`,
			{ headers: { Cookie: cookie } }
		);
		const matchingReviews = JSON.parse(filteredReviews.body).reviews;
		assert.equal(matchingReviews.length, 3);

		const invalidDateFilter = await request(
			server,
			'/api/admin/reviews?startDate=31%2F02&endDate=01%2F03',
			{ headers: { Cookie: cookie } }
		);
		assert.equal(invalidDateFilter.statusCode, 400);
		const incompleteDateRange = await request(server, '/api/admin/reviews?startDate=15%2F12', {
			headers: { Cookie: cookie }
		});
		assert.equal(incompleteDateRange.statusCode, 400);

		database.prepare("INSERT INTO reviews (stars, comment, created_at) VALUES (3, 'intervalo fim', '2020-01-05 12:00:00')").run();
		database.prepare("INSERT INTO reviews (stars, comment, created_at) VALUES (3, 'intervalo início', '2020-12-20 12:00:00')").run();
		const yearCrossingRange = await request(server, '/api/admin/reviews?startDate=15%2F12&endDate=15%2F01&limit=50', {
			headers: { Cookie: cookie }
		});
		const rangeComments = JSON.parse(yearCrossingRange.body).reviews.map((review) => review.comment);
		assert.ok(rangeComments.includes('intervalo início'));
		assert.ok(rangeComments.includes('intervalo fim'));
		const invalidLimit = await request(server, '/api/admin/reviews?limit=5', { headers: { Cookie: cookie } });
		assert.equal(invalidLimit.statusCode, 400);

		const notificationResponse = await request(server, '/api/admin/notifications/refresh', {
			method: 'POST',
			headers: { Cookie: cookie }
		});
		const alerts = JSON.parse(notificationResponse.body).alerts;
		const bathroomAlert = alerts.find((alert) => alert.category === 'Banheiros');
		assert.equal(bathroomAlert.reviewCount, 3);
		assert.equal(bathroomAlert.dates.length, 1);
		assert.equal(bathroomAlert.confirmedAt, null);

		const confirmation = await request(server, `/api/admin/notifications/${bathroomAlert.id}/confirm`, {
			method: 'POST',
			headers: { Cookie: cookie }
		});
		assert.equal(confirmation.statusCode, 200);
		const confirmedAlerts = await request(server, '/api/admin/notifications/refresh', {
			method: 'POST',
			headers: { Cookie: cookie }
		});
		assert.ok(JSON.parse(confirmedAlerts.body).alerts.find((alert) => alert.id === bathroomAlert.id).confirmedAt);

		const deleteReview = await request(server, `/api/admin/reviews/${matchingReviews[0].id}`, {
			method: 'DELETE',
			headers: { Cookie: cookie }
		});
		assert.equal(deleteReview.statusCode, 204);
		const deletedReview = await request(server, `/api/admin/reviews/${matchingReviews[0].id}`, {
			method: 'DELETE',
			headers: { Cookie: cookie }
		});
		assert.equal(deletedReview.statusCode, 404);

		const insertLatest = database.prepare(
			"INSERT INTO reviews (stars, comment, created_at) VALUES (3, ?, datetime('now'))"
		);
		for (let index = 0; index < 12; index += 1) insertLatest.run(`Limite ${index}`);
		const latestTen = await request(server, '/api/admin/reviews?limit=10', { headers: { Cookie: cookie } });
		const latestReviews = JSON.parse(latestTen.body).reviews;
		assert.equal(latestReviews.length, 10);
		assert.equal(latestReviews[0].comment, 'Limite 11');
		const latestTwenty = await request(server, '/api/admin/reviews?limit=20', { headers: { Cookie: cookie } });
		assert.equal(JSON.parse(latestTwenty.body).reviews.length, 18);

		for (let attempt = 0; attempt < 5; attempt += 1) {
			const failedLogin = await request(server, '/api/admin/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ username: 'test-admin', password: 'incorrect-password' })
			});
			assert.equal(failedLogin.statusCode, 401);
		}
		const rateLimitedLogin = await request(server, '/api/admin/login', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ username: 'test-admin', password: 'incorrect-password' })
		});
		assert.equal(rateLimitedLogin.statusCode, 429);

	} finally {
		app.set('trust proxy', false);
		process.env.NODE_ENV = 'test';
		if (employeeId && cookie) {
			await request(server, `/api/admin/employees/${employeeId}`, {
				method: 'DELETE',
				headers: { Cookie: cookie }
			});
		}
		await new Promise((resolve, reject) => {
			server.close((error) => {
				if (error) reject(error);
				else resolve();
			});
		});
	}
});
