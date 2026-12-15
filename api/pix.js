function normalizePixKey(value) {
	if (typeof value !== 'string') return null;
	const key = value.trim();
	if (!key || Buffer.byteLength(key, 'utf8') > 77) return null;

	if (/^[\d./\-\s]+$/.test(key)) {
		const digits = key.replace(/\D/g, '');
		if (digits.length === 11 || digits.length === 14) return digits;
	}

	if (/^[+()\d\-\s]+$/.test(key)) {
		const digits = key.replace(/\D/g, '');
		if (/^55\d{10,11}$/.test(digits)) return `+${digits}`;
	}

	if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key)) return key.toLowerCase();
	if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
		return key.toLowerCase();
	}

	return null;
}

function tlv(tag, value) {
	const length = Buffer.byteLength(value, 'utf8');
	if (length > 99) throw new RangeError(`Pix field ${tag} exceeds the 99-byte limit.`);
	return `${tag}${String(length).padStart(2, '0')}${value}`;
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

function merchantText(value, maxLength, fallback) {
	const normalized = String(value || '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toUpperCase()
		.replace(/[^A-Z0-9 .,&'()+\-]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	let result = '';

	for (const character of normalized) {
		if (Buffer.byteLength(result + character, 'utf8') > maxLength) break;
		result += character;
	}

	return result || fallback;
}

function createPixPayload({ pixKey, employeeName }) {
	const key = normalizePixKey(pixKey);
	if (!key) throw new TypeError('A chave Pix do atendente não é válida.');

	const merchantName = merchantText(employeeName, 25, 'GORJETA');
	const merchantCity = merchantText(process.env.PIX_MERCHANT_CITY || 'BRASIL', 15, 'BRASIL');
	const merchantAccount = tlv('00', 'br.gov.bcb.pix') + tlv('01', key);
	const payload = [
		tlv('00', '01'),
		tlv('01', '11'),
		tlv('26', merchantAccount),
		tlv('52', '0000'),
		tlv('53', '986'),
		tlv('58', 'BR'),
		tlv('59', merchantName),
		tlv('60', merchantCity),
		tlv('62', tlv('05', '***'))
	].join('') + '6304';

	return `${payload}${crc16(payload)}`;
}

module.exports = { createPixPayload, normalizePixKey };
