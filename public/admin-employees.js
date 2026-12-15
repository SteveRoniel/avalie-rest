const dialog = document.querySelector('#employee-dialog');
const employeeForm = document.querySelector('#employee-form');
const photoInput = document.querySelector('#employee-photo');
const photoPreview = document.querySelector('#photo-preview');
const employeeCards = document.querySelector('#employee-cards');
let employees = [];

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

function makeElement(tag, className, text) {
	const element = document.createElement(tag);
	if (className) element.className = className;
	if (text !== undefined) element.textContent = text;
	return element;
}

function renderEmployees() {
	employeeCards.replaceChildren();
	for (const employee of employees) {
		const card = makeElement('article', 'admin-employee-card');
		const image = makeElement('img', 'employee-avatar');
		image.src = employee.photo;
		image.alt = '';

		const details = makeElement('div', 'admin-employee-details');
		details.append(makeElement('strong', '', employee.name));
		details.append(makeElement('span', '', `${employee.reviewCount} avaliações${employee.averageStars ? ` · média ${employee.averageStars} ★` : ''}`));

		const actions = makeElement('div', 'employee-actions');
		const editButton = makeElement('button', 'text-button', 'Editar');
		editButton.type = 'button';
		editButton.addEventListener('click', () => openEmployeeDialog(employee));
		const deleteButton = makeElement('button', 'text-button danger-text', 'Excluir');
		deleteButton.type = 'button';
		deleteButton.addEventListener('click', () => deleteEmployee(employee));
		actions.append(editButton, deleteButton);
		card.append(image, details, actions);
		employeeCards.append(card);
	}

	if (!employees.length) {
		employeeCards.append(makeElement('p', 'empty-state', 'Cadastre o primeiro atendente para começar.'));
	}
}

async function loadEmployees() {
	const result = await api('/admin/employees');
	employees = result.employees;
	renderEmployees();
}

function openEmployeeDialog(employee) {
	employeeForm.reset();
	setMessage(document.querySelector('#employee-message'), '', '');
	document.querySelector('#employee-id').value = employee ? employee.id : '';
	document.querySelector('#employee-name').value = employee ? employee.name : '';
	document.querySelector('#employee-pix').value = employee ? employee.pixKey : '';
	document.querySelector('#dialog-title').textContent = employee ? 'Editar atendente' : 'Novo atendente';
	photoPreview.hidden = !employee;
	photoPreview.src = employee ? employee.photo : '';
	photoInput.required = !employee;
	dialog.showModal();
}

async function fileAsDataUrl(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result);
		reader.onerror = () => reject(new Error('Não foi possível ler a foto selecionada.'));
		reader.readAsDataURL(file);
	});
}

async function deleteEmployee(employee) {
	if (!window.confirm(`Excluir ${employee.name}? As avaliações serão preservadas sem vínculo ao atendente.`)) return;
	try {
		await api(`/admin/employees/${employee.id}`, { method: 'DELETE' });
		await loadEmployees();
	} catch (error) {
		setMessage(document.querySelector('#employee-page-message'), error.message, 'error');
	}
}

document.querySelector('#new-employee-button').addEventListener('click', () => openEmployeeDialog());
document.querySelector('#close-dialog').addEventListener('click', () => dialog.close());
photoInput.addEventListener('change', () => {
	const file = photoInput.files[0];
	if (file) {
		photoPreview.src = URL.createObjectURL(file);
		photoPreview.hidden = false;
	}
});

employeeForm.addEventListener('submit', async (event) => {
	event.preventDefault();
	const data = new FormData(employeeForm);
	const file = photoInput.files[0];
	const currentEmployee = employees.find((employee) => String(employee.id) === data.get('id'));

	if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024)) {
		setMessage(document.querySelector('#employee-message'), 'Escolha uma foto JPG, PNG ou WebP de até 2 MB.', 'error');
		return;
	}
	if (!file && !currentEmployee) {
		setMessage(document.querySelector('#employee-message'), 'Selecione uma foto para o atendente.', 'error');
		return;
	}

	try {
		const photo = file ? await fileAsDataUrl(file) : currentEmployee.photo;
		const payload = JSON.stringify({
			name: data.get('name'),
			pixKey: data.get('pixKey'),
			photo
		});
		const isEditing = Boolean(currentEmployee);
		await api(isEditing ? `/admin/employees/${currentEmployee.id}` : '/admin/employees', {
			method: isEditing ? 'PUT' : 'POST',
			body: payload
		});
		dialog.close();
		await loadEmployees();
	} catch (error) {
		setMessage(document.querySelector('#employee-message'), error.message, 'error');
	}
});

document.querySelector('#employee-logout-button').addEventListener('click', async () => {
	try {
		await api('/admin/logout', { method: 'POST' });
		window.location.assign('/admin');
	} catch (error) {
		setMessage(document.querySelector('#employee-page-message'), error.message, 'error');
	}
});

api('/admin/session')
	.then(({ authenticated }) => {
		if (!authenticated) {
			window.location.replace('/admin');
			return;
		}
		return loadEmployees();
	})
	.catch((error) => {
		setMessage(document.querySelector('#employee-page-message'), error.message, 'error');
	});
