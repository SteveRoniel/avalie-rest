const loginView = document.querySelector('#login-view');
const dashboardView = document.querySelector('#dashboard-view');
const loginForm = document.querySelector('#login-form');
const loginMessage = document.querySelector('#login-message');
const logoutButton = document.querySelector('#logout-button');
const notificationToggle = document.querySelector('#notification-toggle');
const notificationPanel = document.querySelector('#notification-panel');
let employees = [];
let notifications = [];

function setMessage(element, message, type) {
	element.textContent = message;
	element.className = `form-message ${type}`;
}

async function api(path, options) {
	const response = await fetch(`/api${path}`, {
		...options,
		headers: {
			...(options && options.body ? { 'Content-Type': 'application/json' } : {}),
			...(options ? options.headers : {})
		}
	});
	if (response.status === 204) return null;
	const data = await response.json();
	if (!response.ok) throw new Error(data.error || 'Ocorreu um erro.');
	return data;
}

function formatDate(value) {
	const [year, month, day] = value.slice(0, 10).split('-');
	return `${day}/${month}/${year}`;
}

function formatReviewDate(value) {
	const [date, time = '00:00:00'] = value.split(' ');
	const timestamp = new Date(`${date}T${time}Z`);
	if (Number.isNaN(timestamp.getTime())) return formatDate(value);

	const parts = new Intl.DateTimeFormat('pt-BR', {
		day: '2-digit',
		month: '2-digit',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(timestamp);
	const part = (type) => parts.find((item) => item.type === type).value;
	return `${part('day')}/${part('month')}/${part('year')} às ${part('hour')}:${part('minute')}`;
}

function makeElement(tag, className, text) {
	const element = document.createElement(tag);
	if (className) element.className = className;
	if (text !== undefined) element.textContent = text;
	return element;
}

function updateNotificationBell() {
	const unreadCount = notifications.filter((notification) => !notification.confirmedAt).length;
	const badge = document.querySelector('#notification-count');
	badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
	badge.hidden = unreadCount === 0;
	document.querySelector('#notification-summary').textContent =
		unreadCount ? `${unreadCount} não lidas` : 'Tudo em dia';
	notificationToggle.setAttribute(
		'aria-label',
		unreadCount ? `Abrir notificações, ${unreadCount} não lidas` : 'Abrir notificações'
	);
}

function renderReviews(reviews) {
	const body = document.querySelector('#reviews-body');
	body.replaceChildren();
	document.querySelector('#empty-reviews').hidden = reviews.length > 0;

	for (const review of reviews) {
		const row = document.createElement('tr');
		const categoryCell = makeElement('td', 'review-category-cell');
		const categoryScores = makeElement('div', 'review-categories');
		for (const [label, score] of [
			['Comida', review.foodStars],
			['Banheiros', review.bathroomStars],
			['Atendimento', review.serviceStars],
			['Recepção', review.receptionStars]
		]) {
			categoryScores.append(
				makeElement('span', 'review-category-score', `${label}: ${score ? `${'★'.repeat(score)}${'☆'.repeat(5 - score)}` : '—'}`)
			);
		}
		categoryCell.append(categoryScores);

		const actionCell = document.createElement('td');
		const deleteButton = makeElement('button', 'text-button danger-text review-delete-button', 'Apagar');
		deleteButton.type = 'button';
		deleteButton.setAttribute('aria-label', `Apagar avaliação de ${review.employeeName}, ${formatReviewDate(review.createdAt)}`);
		deleteButton.addEventListener('click', async () => {
			if (!window.confirm('Apagar esta avaliação definitivamente? Esta ação não pode ser desfeita.')) return;
			try {
				await api(`/admin/reviews/${review.id}`, { method: 'DELETE' });
				await loadDashboard();
			} catch (error) {
				setMessage(document.querySelector('#dashboard-message'), error.message, 'error');
			}
		});
		actionCell.append(deleteButton);

		row.append(
			makeElement('td', 'review-employee', review.employeeName),
			makeElement('td', 'review-stars', `${'★'.repeat(review.stars)}${'☆'.repeat(5 - review.stars)}`),
			categoryCell,
			makeElement('td', 'review-comment', review.comment || '—'),
			makeElement('td', 'review-date', formatReviewDate(review.createdAt)),
			actionCell
		);
		body.append(row);
	}

	const average = reviews.length
		? reviews.reduce((sum, review) => sum + review.stars, 0) / reviews.length
		: null;
	document.querySelector('#total-reviews').textContent = reviews.length;
	document.querySelector('#average-rating').replaceChildren(
		document.createTextNode(average === null ? '—' : average.toFixed(1)),
		makeElement('small', '', ' / 5')
	);
	document.querySelector('#total-employees').textContent = employees.length;
}

function populateEmployeeFilter() {
	const select = document.querySelector('#filter-employee');
	const selectedValue = select.value || 'all';
	select.replaceChildren(
		new Option('Todos', 'all'),
		new Option('Sem atendente', 'unassigned')
	);
	for (const employee of employees) {
		select.add(new Option(employee.name, String(employee.id)));
	}
	select.value = [...select.options].some((option) => option.value === selectedValue)
		? selectedValue
		: 'all';
}

async function loadReviews() {
	const filters = new URLSearchParams();
	const rating = document.querySelector('#filter-rating').value;
	const comments = document.querySelector('#filter-comments').value;
	const employeeId = document.querySelector('#filter-employee').value;
	const startDate = document.querySelector('#filter-start-date').value.trim();
	const endDate = document.querySelector('#filter-end-date').value.trim();
	const limit = document.querySelector('#filter-limit').value;
	if (rating !== 'all') filters.set('rating', rating);
	if (comments !== 'all') filters.set('comments', comments);
	if (employeeId !== 'all') filters.set('employeeId', employeeId);
	if (startDate) filters.set('startDate', startDate);
	if (endDate) filters.set('endDate', endDate);
	filters.set('limit', limit);

	const query = filters.toString();
	const result = await api(`/admin/reviews?${query}`);
	renderReviews(result.reviews);
}

function renderNotifications(alerts) {
	notifications = alerts;
	const container = document.querySelector('#notification-cards');
	container.replaceChildren();
	document.querySelector('#empty-notifications').hidden = alerts.length > 0;

	for (const alert of alerts) {
		const card = makeElement('article', `notification-card${alert.confirmedAt ? ' is-confirmed' : ''}`);
		const header = makeElement('div', 'notification-heading');
		header.append(
			makeElement('h3', '', `${alert.category}: ${alert.dayPattern}`),
			makeElement('span', 'notification-count', `${alert.reviewCount} reclamações`)
		);
		const dates = alert.dates.map(formatDate).join(', ');
		card.append(
			header,
			makeElement('p', 'notification-description', `Recebemos ${alert.reviewCount} avaliações de 1–2 estrelas sobre ${alert.category.toLowerCase()} em ${alert.dayPattern} nos últimos 30 dias.`),
			makeElement('p', 'notification-dates', `Datas identificadas: ${dates}`)
		);

		const confirmation = makeElement('label', 'notification-confirmation');
		const checkbox = document.createElement('input');
		checkbox.type = 'checkbox';
		checkbox.checked = Boolean(alert.confirmedAt);
		checkbox.disabled = checkbox.checked;
		confirmation.append(
			checkbox,
			makeElement('span', '', alert.confirmedAt
				? `Confirmada em ${formatDate(alert.confirmedAt)}`
				: 'Confirmo que analisei esta notificação')
		);
		card.append(confirmation);
		container.append(card);

		checkbox.addEventListener('change', async () => {
			if (!checkbox.checked) return;
			checkbox.disabled = true;
			try {
				await api(`/admin/notifications/${alert.id}/confirm`, { method: 'POST' });
				alert.confirmedAt = new Date().toISOString();
				card.classList.add('is-confirmed');
				confirmation.querySelector('span').textContent = `Confirmada em ${formatDate(alert.confirmedAt)}`;
				updateNotificationBell();
			} catch (error) {
				checkbox.checked = false;
				checkbox.disabled = false;
				setMessage(document.querySelector('#dashboard-message'), error.message, 'error');
			}
		});
	}
	updateNotificationBell();
}

async function loadDashboard() {
	const [employeeData, notificationData] = await Promise.all([
		api('/admin/employees'),
		api('/admin/notifications/refresh', { method: 'POST' })
	]);
	employees = employeeData.employees;
	populateEmployeeFilter();
	renderNotifications(notificationData.alerts);
	await loadReviews();
}

async function showDashboard() {
	loginView.hidden = true;
	dashboardView.hidden = false;
	logoutButton.hidden = false;
	notificationToggle.hidden = false;
	try {
		await loadDashboard();
	} catch (error) {
		setMessage(document.querySelector('#dashboard-message'), error.message, 'error');
	}
}

loginForm.addEventListener('submit', async (event) => {
	event.preventDefault();
	const formData = new FormData(loginForm);
	try {
		await api('/admin/login', {
			method: 'POST',
			body: JSON.stringify({
				username: formData.get('username'),
				password: formData.get('password')
			})
		});
		await showDashboard();
	} catch (error) {
		setMessage(loginMessage, error.message, 'error');
	}
});

logoutButton.addEventListener('click', async () => {
	try {
		await api('/admin/logout', { method: 'POST' });
		dashboardView.hidden = true;
		loginView.hidden = false;
		logoutButton.hidden = true;
		notificationToggle.hidden = true;
		notificationPanel.hidden = true;
		loginForm.reset();
	} catch (error) {
		setMessage(document.querySelector('#dashboard-message'), error.message, 'error');
	}
});

notificationToggle.addEventListener('click', () => {
	notificationPanel.hidden = !notificationPanel.hidden;
	notificationToggle.setAttribute('aria-expanded', String(!notificationPanel.hidden));
});

document.addEventListener('click', (event) => {
	if (!notificationPanel.hidden && !event.target.closest('.admin-topbar')) {
		notificationPanel.hidden = true;
		notificationToggle.setAttribute('aria-expanded', 'false');
	}
});

document.addEventListener('keydown', (event) => {
	if (event.key === 'Escape' && !notificationPanel.hidden) {
		notificationPanel.hidden = true;
		notificationToggle.setAttribute('aria-expanded', 'false');
		notificationToggle.focus();
	}
});

document.querySelector('#review-filters').addEventListener('submit', async (event) => {
	event.preventDefault();
	try {
		await loadReviews();
		setMessage(document.querySelector('#dashboard-message'), '', '');
	} catch (error) {
		setMessage(document.querySelector('#dashboard-message'), error.message, 'error');
	}
});

document.querySelector('#review-filters').addEventListener('reset', () => {
	setTimeout(() => {
		loadReviews().catch((error) => setMessage(document.querySelector('#dashboard-message'), error.message, 'error'));
	}, 0);
});

api('/admin/session')
	.then(({ authenticated }) => {
		if (authenticated) {
			showDashboard();
			return;
		}
		loginView.hidden = false;
		dashboardView.hidden = true;
	})
	.catch((error) => setMessage(loginMessage, error.message, 'error'));
