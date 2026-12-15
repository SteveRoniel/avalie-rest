const crypto = require('node:crypto');
const express = require('express');
const QRCode = require('qrcode');
const database = require('../database');
const { createPixPayload, normalizePixKey } = require('../pix');

const router = express.Router();
const sessions = new Map();
const loginAttempts = new Map();
const sessionCookie = 'avalie_admin';
const sessionDuration = 24 * 60 * 60 * 1000;
const loginWindow = 15 * 60 * 1000;
const loginLockout = 15 * 60 * 1000;
const maxLoginFailures = 5;
const maxLoginAttemptEntries = 10000;
const adminUsername = process.env.ADMIN_USERNAME.trim();
const adminPassword = process.env.ADMIN_PASSWORD;
const maxPhotoBytes = 2 * 1024 * 1024;
const photoPattern = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const complaintCategories = [
	{ column: 'food_stars', label: 'Comida' },
	{ column: 'bathroom_stars', label: 'Banheiros' },
	{ column: 'reception_stars', label: 'Recepção' },
	{ column: 'service_stars', label: 'Atendimento' }
];

function getCookie(req, name) {
	const cookie = (req.headers.cookie || '')
		.split(';')
		.map((part) => part.trim())
		.find((part) => part.startsWith(`${name}=`));
	return cookie ? cookie.slice(name.length + 1) : undefined;
}

function getLoginAttempt(clientIp, now) {
	let attempt = loginAttempts.get(clientIp);
	if (!attempt || (now >= attempt.windowExpiresAt && now >= attempt.lockedUntil)) {
		if (!attempt && loginAttempts.size >= maxLoginAttemptEntries) {
			loginAttempts.delete(loginAttempts.keys().next().value);
		}
		attempt = { failures: 0, windowExpiresAt: now + loginWindow, lockedUntil: 0 };
		loginAttempts.set(clientIp, attempt);
	}
	return attempt;
}

function matchesPassword(value) {
	if (typeof value !== 'string' || Buffer.byteLength(value) > 256) return false;
	const actual = Buffer.from(value);
	const expected = Buffer.from(adminPassword);
	return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function shouldUseSecureCookie() {
	return process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';
}

function isValidPhoto(photo) {
	if (typeof photo !== 'string') return false;
	const match = photoPattern.exec(photo);
	return Boolean(match && Buffer.from(match[2], 'base64').length <= maxPhotoBytes);
}

function readEmployee(body) {
	body = body || {};
	const name = typeof body.name === 'string' ? body.name.trim() : '';
	const pixKey = normalizePixKey(body.pixKey);
	const photo = body.photo;

	if (!name || name.length > 100) {
		return { error: 'Informe um nome com até 100 caracteres.' };
	}
	if (!pixKey) {
		return { error: 'Informe uma chave Pix válida: CPF/CNPJ, e-mail, telefone +55 ou chave aleatória.' };
	}
	if (!isValidPhoto(photo)) {
		return { error: 'Envie uma foto JPG, PNG ou WebP de até 2 MB.' };
	}

	return { employee: { name, pixKey, photo } };
}

function employeeIdFromRequest(req) {
	const id = Number(req.params.id);
	return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function isValidReferenceDate(value) {
	if (typeof value !== 'string' || !/^\d{2}\/\d{2}$/.test(value)) return false;
	const [day, month] = value.split('/').map(Number);
	const lastDay = new Date(Date.UTC(2000, month, 0)).getUTCDate();
	return month >= 1 && month <= 12 && day >= 1 && day <= lastDay;
}

function referenceDateKey(value) {
	const [day, month] = value.split('/');
	return `${month}${day}`;
}

function findComplaintPatterns() {
	const recentReviews = database.prepare(`
		SELECT date(created_at) AS reviewDate, strftime('%w', created_at) AS weekday,
			food_stars AS foodStars, bathroom_stars AS bathroomStars,
			reception_stars AS receptionStars, service_stars AS serviceStars
		FROM reviews
		WHERE created_at >= datetime('now', '-30 days')
	`).all();
	const patterns = new Map();
	const valuesByColumn = {
		food_stars: 'foodStars',
		bathroom_stars: 'bathroomStars',
		reception_stars: 'receptionStars',
		service_stars: 'serviceStars'
	};

	for (const review of recentReviews) {
		const dayPattern = review.weekday === '0' || review.weekday === '6'
			? 'fins de semana'
			: 'dias úteis';
		for (const category of complaintCategories) {
			const rating = review[valuesByColumn[category.column]];
			if (rating === null || rating > 2) continue;

			const key = `${category.label}|${dayPattern}`;
			if (!patterns.has(key)) {
				patterns.set(key, {
					category: category.label,
					dayPattern,
					count: 0,
					dates: new Set()
				});
			}
			const pattern = patterns.get(key);
			pattern.count += 1;
			pattern.dates.add(review.reviewDate);
		}
	}

	return [...patterns.values()]
		.filter((pattern) => pattern.count >= 3)
		.map((pattern) => ({ ...pattern, dates: [...pattern.dates].sort() }));
}

function requireAdmin(req, res, next) {
	const token = getCookie(req, sessionCookie);
	const expiresAt = token && sessions.get(token);

	if (!expiresAt || expiresAt <= Date.now()) {
		if (token) sessions.delete(token);
		return res.status(401).json({ error: 'Autenticação necessária.' });
	}

	return next();
}

router.get('/public/employees', (req, res) => {
	const employees = database.prepare(
		'SELECT id, name, photo FROM employees ORDER BY name COLLATE NOCASE'
	).all();
	res.json({ employees });
});

router.post('/public/reviews', async (req, res) => {
	const body = req.body || {};
	const employeeId = body.employeeId === undefined || body.employeeId === null || body.employeeId === ''
		? null
		: Number(body.employeeId);
	const stars = Number(body.stars);
	const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
	const categoryRatings = ['foodStars', 'bathroomStars', 'receptionStars', 'serviceStars'];
	const categoryValues = categoryRatings.map((key) => {
		if (body[key] === undefined || body[key] === null || body[key] === '') return null;
		return Number(body[key]);
	});

	if (employeeId !== null && (!Number.isSafeInteger(employeeId) || employeeId < 1)) {
		return res.status(400).json({ error: 'O atendente selecionado é inválido.' });
	}
	if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
		return res.status(400).json({ error: 'Selecione uma avaliação de 1 a 5 estrelas.' });
	}
	if (categoryValues.some((value) => value !== null && (!Number.isInteger(value) || value < 1 || value > 5))) {
		return res.status(400).json({ error: 'As avaliações por categoria devem ser de 1 a 5 estrelas.' });
	}
	if (comment.length > 2000) {
		return res.status(400).json({ error: 'O comentário deve ter até 2000 caracteres.' });
	}
	let employeeName = null;
	let tip = null;
	if (employeeId !== null) {
		const employee = database.prepare('SELECT id, name, pix_key AS pixKey FROM employees WHERE id = ?').get(employeeId);
		if (!employee) return res.status(400).json({ error: 'O atendente selecionado não está disponível.' });
		employeeName = employee.name;
		if (!normalizePixKey(employee.pixKey)) {
			return res.status(400).json({
				error: 'A chave Pix deste atendente precisa ser atualizada. Volte e escolha “Prefiro não informar” para continuar.'
			});
		}
		const pixCode = createPixPayload({ pixKey: employee.pixKey, employeeName });
		const qrCodeDataUrl = await QRCode.toDataURL(pixCode, {
			errorCorrectionLevel: 'M',
			margin: 1,
			width: 280
		});
		tip = { employeeName, pixCode, qrCodeDataUrl };
	}

	const result = database.prepare(
		`INSERT INTO reviews (
			employee_id, employee_name, stars, food_stars, bathroom_stars,
			reception_stars, service_stars, comment
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
	).run(employeeId, employeeName, stars, ...categoryValues, comment);

	return res.status(201).json({ id: Number(result.lastInsertRowid), tip });
});

router.post('/admin/login', (req, res) => {
	const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
	const now = Date.now();
	const attempt = getLoginAttempt(clientIp, now);
	if (attempt.lockedUntil > now) {
		return res.status(429).json({ error: 'Muitas tentativas de login. Tente novamente mais tarde.' });
	}

	const body = req.body || {};
	if (body.username !== adminUsername || !matchesPassword(body.password)) {
		attempt.failures += 1;
		if (attempt.failures >= maxLoginFailures) attempt.lockedUntil = now + loginLockout;
		return res.status(401).json({ error: 'Usuário ou senha incorretos.' });
	}

	loginAttempts.delete(clientIp);
	const token = crypto.randomBytes(32).toString('hex');
	sessions.set(token, now + sessionDuration);
	res.setHeader(
		'Set-Cookie',
		`${sessionCookie}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionDuration / 1000}${shouldUseSecureCookie() ? '; Secure' : ''}`
	);
	return res.json({ ok: true });
});

router.post('/admin/logout', requireAdmin, (req, res) => {
	const token = getCookie(req, sessionCookie);
	if (token) sessions.delete(token);
	res.setHeader(
		'Set-Cookie',
		`${sessionCookie}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${shouldUseSecureCookie() ? '; Secure' : ''}`
	);
	return res.json({ ok: true });
});

router.get('/admin/session', (req, res) => {
	const token = getCookie(req, sessionCookie);
	const expiresAt = token && sessions.get(token);
	if (!expiresAt || expiresAt <= Date.now()) {
		if (token) sessions.delete(token);
		return res.json({ authenticated: false });
	}
	return res.json({ authenticated: true });
});

router.get('/admin/employees', requireAdmin, (req, res) => {
	const employees = database.prepare(`
		SELECT e.id, e.name, e.pix_key AS pixKey, e.photo, e.created_at AS createdAt,
			COUNT(r.id) AS reviewCount,
			ROUND(AVG(r.stars), 1) AS averageStars
		FROM employees e
		LEFT JOIN reviews r ON r.employee_id = e.id
		GROUP BY e.id
		ORDER BY e.name COLLATE NOCASE
	`).all();
	res.json({ employees });
});

router.post('/admin/employees', requireAdmin, (req, res) => {
	const { employee, error } = readEmployee(req.body);
	if (error) return res.status(400).json({ error });

	const result = database.prepare(
		'INSERT INTO employees (name, pix_key, photo) VALUES (?, ?, ?)'
	).run(employee.name, employee.pixKey, employee.photo);
	return res.status(201).json({ id: Number(result.lastInsertRowid) });
});

router.put('/admin/employees/:id', requireAdmin, (req, res) => {
	const id = employeeIdFromRequest(req);
	if (!id) return res.status(400).json({ error: 'Identificador inválido.' });
	const { employee, error } = readEmployee(req.body);
	if (error) return res.status(400).json({ error });

	const result = database.prepare(
		'UPDATE employees SET name = ?, pix_key = ?, photo = ? WHERE id = ?'
	).run(employee.name, employee.pixKey, employee.photo, id);
	if (result.changes === 0) return res.status(404).json({ error: 'Funcionário não encontrado.' });
	return res.json({ ok: true });
});

router.delete('/admin/employees/:id', requireAdmin, (req, res) => {
	const id = employeeIdFromRequest(req);
	if (!id) return res.status(400).json({ error: 'Identificador inválido.' });
	const result = database.prepare('DELETE FROM employees WHERE id = ?').run(id);
	if (result.changes === 0) return res.status(404).json({ error: 'Funcionário não encontrado.' });
	return res.status(204).end();
});

router.get('/admin/reviews', requireAdmin, (req, res) => {
	const filters = req.query;
	const rating = filters.rating || 'all';
	const comments = filters.comments || 'all';
	const employeeId = filters.employeeId || 'all';
	const startDate = filters.startDate || '';
	const endDate = filters.endDate || '';
	const limit = filters.limit || '10';
	const conditions = [];
	const parameters = [];

	if (!['all', 'good', 'bad'].includes(rating)) {
		return res.status(400).json({ error: 'Filtro de avaliação inválido.' });
	}
	if (!['all', 'with', 'without'].includes(comments)) {
		return res.status(400).json({ error: 'Filtro de comentário inválido.' });
	}
	if (rating === 'good') conditions.push('r.stars >= 4');
	if (rating === 'bad') conditions.push('r.stars <= 2');
	if (comments === 'with') conditions.push("TRIM(r.comment) <> ''");
	if (comments === 'without') conditions.push("TRIM(r.comment) = ''");
	if (!['10', '20', '50'].includes(limit)) {
		return res.status(400).json({ error: 'Escolha exibir 10, 20 ou 50 avaliações.' });
	}
	if (employeeId === 'unassigned') {
		conditions.push('r.employee_id IS NULL');
	} else if (employeeId !== 'all') {
		const parsedEmployeeId = Number(employeeId);
		if (!Number.isSafeInteger(parsedEmployeeId) || parsedEmployeeId < 1) {
			return res.status(400).json({ error: 'Filtro de atendente inválido.' });
		}
		conditions.push('r.employee_id = ?');
		parameters.push(parsedEmployeeId);
	}
	if (Boolean(startDate) !== Boolean(endDate)) {
		return res.status(400).json({ error: 'Informe as datas de início e fim.' });
	}
	if (startDate && (!isValidReferenceDate(startDate) || !isValidReferenceDate(endDate))) {
		return res.status(400).json({ error: 'Informe as datas no formato DD/MM.' });
	}
	if (startDate) {
		const startKey = referenceDateKey(startDate);
		const endKey = referenceDateKey(endDate);
		if (startKey <= endKey) {
			conditions.push("strftime('%m%d', r.created_at) BETWEEN ? AND ?");
			parameters.push(startKey, endKey);
		} else {
			conditions.push("(strftime('%m%d', r.created_at) >= ? OR strftime('%m%d', r.created_at) <= ?)");
			parameters.push(startKey, endKey);
		}
	}

	const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
	parameters.push(Number(limit));
	const reviews = database.prepare(`
		SELECT r.id, COALESCE(e.name, r.employee_name, 'Atendente não informado') AS employeeName,
			r.stars, r.food_stars AS foodStars, r.bathroom_stars AS bathroomStars,
			r.reception_stars AS receptionStars, r.service_stars AS serviceStars,
			r.comment, r.created_at AS createdAt
		FROM reviews r
		LEFT JOIN employees e ON e.id = r.employee_id
		${whereClause}
		ORDER BY r.created_at DESC, r.id DESC
		LIMIT ?
	`).all(...parameters);
	res.json({ reviews });
});

router.delete('/admin/reviews/:id', requireAdmin, (req, res) => {
	const id = employeeIdFromRequest(req);
	if (!id) return res.status(400).json({ error: 'Identificador inválido.' });
	const result = database.prepare('DELETE FROM reviews WHERE id = ?').run(id);
	if (result.changes === 0) return res.status(404).json({ error: 'Avaliação não encontrada.' });
	return res.status(204).end();
});

router.post('/admin/notifications/refresh', requireAdmin, (req, res) => {
	const activePatterns = findComplaintPatterns();
	const upsertNotification = database.prepare(`
		INSERT INTO notifications (category, day_pattern, review_count, dates_json)
		VALUES (?, ?, ?, ?)
		ON CONFLICT(category, day_pattern) DO UPDATE SET
			review_count = excluded.review_count,
			dates_json = excluded.dates_json,
			confirmed_at = NULL,
			updated_at = datetime('now')
		WHERE notifications.review_count != excluded.review_count
			OR notifications.dates_json != excluded.dates_json
	`);

	for (const pattern of activePatterns) {
		upsertNotification.run(
			pattern.category,
			pattern.dayPattern,
			pattern.count,
			JSON.stringify(pattern.dates)
		);
	}

	const activeKeys = new Set(activePatterns.map((pattern) => `${pattern.category}|${pattern.dayPattern}`));
	const alerts = database.prepare(`
		SELECT id, category, day_pattern AS dayPattern, review_count AS reviewCount,
			dates_json AS dates, confirmed_at AS confirmedAt
		FROM notifications
		ORDER BY confirmed_at IS NOT NULL, updated_at DESC
	`).all().map((alert) => ({
		...alert,
		dates: JSON.parse(alert.dates)
	})).filter((alert) => activeKeys.has(`${alert.category}|${alert.dayPattern}`));

	return res.json({ alerts });
});

router.post('/admin/notifications/:id/confirm', requireAdmin, (req, res) => {
	const id = employeeIdFromRequest(req);
	if (!id) return res.status(400).json({ error: 'Identificador inválido.' });
	const result = database.prepare(
		"UPDATE notifications SET confirmed_at = COALESCE(confirmed_at, datetime('now')) WHERE id = ?"
	).run(id);
	if (result.changes === 0) return res.status(404).json({ error: 'Notificação não encontrada.' });
	return res.json({ ok: true });
});

module.exports = router;
