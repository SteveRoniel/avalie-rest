const express = require('express');

const router = express.Router();

router.get('/', (req, res) => {
	res.json({ message: 'API is running' });
});

router.get('/health', (req, res) => {
	if (!req.app.locals.isReady) {
		return res.status(202).json({ status: 'starting' });
	}

	return res.status(200).json({ status: 'ok' });
});

module.exports = router;