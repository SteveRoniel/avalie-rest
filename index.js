const fs = require('node:fs');
const express = require('express');
const path = require('node:path');
const envPath = path.join(__dirname, '.env');

if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const adminUsername = process.env.ADMIN_USERNAME && process.env.ADMIN_USERNAME.trim();
const adminPassword = process.env.ADMIN_PASSWORD;
if (!adminUsername || !adminPassword || Buffer.byteLength(adminPassword) < 16) {
	throw new Error('Configure ADMIN_USERNAME and a unique ADMIN_PASSWORD of at least 16 characters in .env or the environment.');
}
if (Buffer.byteLength(adminPassword) > 256) {
	throw new Error('ADMIN_PASSWORD must not exceed 256 characters.');
}

const generalRoutes = require('./api/routes/generalRoutes');
const appRoutes = require('./api/routes/appRoutes');

const app = express();
const webRouter = express.Router();
const port = process.env.PORT || 3000;
const host = process.env.HOST || '127.0.0.1';
const trustedProxy = process.env.TRUST_PROXY;

if (trustedProxy && trustedProxy !== 'false') {
	app.set('trust proxy', trustedProxy === 'true' ? 1 : trustedProxy);
}

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));

app.locals.isReady = false;
app.use('/api/admin/login', (req, res, next) => {
	if ((process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true') && !req.secure) {
		return res.status(403).json({ error: 'O login administrativo exige uma conexão HTTPS.' });
	}
	return next();
});
app.use('/api', generalRoutes);
app.use('/api', appRoutes);

// Web routes
webRouter.get('/', (req, res) => {
	res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

webRouter.get('/admin', (req, res) => {
	res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

webRouter.get('/admin/atendentes', (req, res) => {
	res.sendFile(path.join(__dirname, 'public', 'admin-employees.html'));
});

app.use('/', webRouter);
app.use(express.static(path.join(__dirname, 'public')));

app.use((req, res) => {
	res.status(404).json({ error: 'Not found' });
});

app.use((error, req, res, next) => {
	console.error(error);
	if (res.headersSent) return next(error);
	return res.status(error.status || 500).json({
		error: error.status && error.status < 500 ? error.message : 'Erro interno do servidor.'
	});
});

if (require.main === module) {
	app.listen(port, host, () => {
		app.locals.isReady = true;
		console.log(`Server listening on http://${host}:${port}`);
	});
}

module.exports = app;
