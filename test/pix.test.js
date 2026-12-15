const assert = require('node:assert/strict');
const test = require('node:test');
const { createPixPayload, normalizePixKey } = require('../api/pix');

function parseFields(payload) {
	const fields = [];
	let offset = 0;
	while (offset < payload.length) {
		const tag = payload.slice(offset, offset + 2);
		const length = Number(payload.slice(offset + 2, offset + 4));
		const value = payload.slice(offset + 4, offset + 4 + length);
		assert.equal(value.length, length, `Invalid length for Pix field ${tag}`);
		fields.push({ tag, value });
		offset += 4 + length;
	}
	return fields;
}

function crc16(value) {
	let crc = 0xffff;
	for (const byte of Buffer.from(value, 'utf8')) {
		crc ^= byte << 8;
		for (let bit = 0; bit < 8; bit += 1) {
			crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
			crc &= 0xffff;
		}
	}
	return crc.toString(16).toUpperCase().padStart(4, '0');
}

test('Pix payload contains the attendant key and has no fixed amount', () => {
	assert.equal(normalizePixKey('  Person@Example.com '), 'person@example.com');
	assert.equal(normalizePixKey('+55 (11) 99999-1234'), '+5511999991234');
	assert.equal(normalizePixKey('not a pix key'), null);

	const payload = createPixPayload({ pixKey: 'person@example.com', employeeName: 'João Silva' });
	const fields = parseFields(payload);
	const values = Object.fromEntries(fields.map(({ tag, value }) => [tag, value]));
	const accountFields = parseFields(values['26']);
	const account = Object.fromEntries(accountFields.map(({ tag, value }) => [tag, value]));

	assert.equal(values['00'], '01');
	assert.equal(values['01'], '11');
	assert.equal(values['53'], '986');
	assert.equal(values['58'], 'BR');
	assert.equal(values['54'], undefined);
	assert.equal(account['00'], 'br.gov.bcb.pix');
	assert.equal(account['01'], 'person@example.com');
	assert.equal(payload.slice(-4), crc16(payload.slice(0, -4)));
});
