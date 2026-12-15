const form = document.querySelector('#review-form');
const employeeList = document.querySelector('#employee-list');
const formMessage = document.querySelector('#form-message');
const thankYouView = document.querySelector('#thank-you-view');
const progress = document.querySelector('.journey-progress');
const steps = [...document.querySelectorAll('.journey-step')];
let activeStep = 1;
let ratingTransition;

function showMessage(message, type) {
	formMessage.textContent = message;
	formMessage.className = `form-message ${type}`;
}

function showStep(step) {
	activeStep = step;
	document.body.dataset.journeyStep = step;
	for (const section of steps) {
		section.hidden = Number(section.dataset.step) !== step;
	}
	for (const marker of document.querySelectorAll('[data-progress-step]')) {
		const markerStep = Number(marker.dataset.progressStep);
		marker.classList.toggle('is-current', markerStep === step);
		marker.classList.toggle('is-complete', markerStep < step);
		if (markerStep === step) marker.setAttribute('aria-current', 'step');
		else marker.removeAttribute('aria-current');
	}
	document.querySelector('#progress-fill').style.width = `${((step - 1) / 3) * 100}%`;
	showMessage('', '');
	steps[step - 1].querySelector('h1').focus({ preventScroll: true });
	window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function loadEmployees() {
	try {
		const response = await fetch('/api/public/employees');
		if (!response.ok) throw new Error('Não foi possível carregar a equipe.');
		const { employees } = await response.json();

		employeeList.replaceChildren();
		for (const employee of employees) {
			const label = document.createElement('label');
			label.className = 'employee-option';
			const input = document.createElement('input');
			input.type = 'radio';
			input.name = 'employeeId';
			input.value = employee.id;

			const image = document.createElement('img');
			image.src = employee.photo;
			image.alt = '';
			image.className = 'employee-avatar';

			const name = document.createElement('span');
			name.className = 'employee-name';
			name.textContent = employee.name;
			label.append(input, image, name);
			employeeList.append(label);
		}

		const skipLabel = document.createElement('label');
		skipLabel.className = 'employee-option employee-skip';
		const skipInput = document.createElement('input');
		skipInput.type = 'radio';
		skipInput.name = 'employeeId';
		skipInput.value = '';
		skipLabel.append(skipInput, document.createTextNode('Prefiro não informar'));
		employeeList.append(skipLabel);
	} catch (error) {
		employeeList.replaceChildren();
		const message = document.createElement('p');
		message.className = 'muted error-text';
		message.textContent = error.message;
		employeeList.append(message);
	}
}

form.addEventListener('change', (event) => {
	if (event.target.name !== 'stars') return;
	clearTimeout(ratingTransition);
	ratingTransition = setTimeout(() => showStep(2), 180);
});

for (const button of document.querySelectorAll('[data-back]')) {
	button.addEventListener('click', () => showStep(Number(button.dataset.back)));
}

document.querySelector('[data-next="3"]').addEventListener('click', () => showStep(3));

form.addEventListener('submit', async (event) => {
	event.preventDefault();
	if (activeStep !== 3 || !form.reportValidity()) return;

	const formData = new FormData(form);
	const optionalRating = (name) => {
		const value = formData.get(name);
		return value ? Number(value) : null;
	};
	const payload = {
		stars: optionalRating('stars'),
		foodStars: optionalRating('foodStars'),
		bathroomStars: optionalRating('bathroomStars'),
		receptionStars: optionalRating('receptionStars'),
		serviceStars: optionalRating('serviceStars'),
		employeeId: optionalRating('employeeId'),
		comment: formData.get('comment')
	};
	const button = form.querySelector('button[type="submit"]');
	button.disabled = true;
	showMessage('Enviando sua avaliação...', '');

	try {
		const response = await fetch('/api/public/reviews', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload)
		});
		const result = await response.json();
		if (!response.ok) throw new Error(result.error || 'Não foi possível enviar sua avaliação.');

		const tipPayment = document.querySelector('#tip-payment');
		const tipUnavailable = document.querySelector('#tip-unavailable');
		if (result.tip) {
			document.querySelector('#tip-recipient').textContent =
				`Sua gorjeta vai direto para ${result.tip.employeeName}.`;
			document.querySelector('#pix-qr').src = result.tip.qrCodeDataUrl;
			document.querySelector('#pix-code').value = result.tip.pixCode;
			tipPayment.hidden = false;
			tipUnavailable.hidden = true;
		} else {
			tipPayment.hidden = true;
			tipUnavailable.hidden = false;
		}
		showStep(4);
	} catch (error) {
		showMessage(error.message, 'error');
	} finally {
		button.disabled = false;
	}
});

document.querySelector('#copy-pix-button').addEventListener('click', async () => {
	const pixCode = document.querySelector('#pix-code');
	const copyMessage = document.querySelector('#copy-message');
	try {
		if (navigator.clipboard && navigator.clipboard.writeText) {
			await navigator.clipboard.writeText(pixCode.value);
		} else {
			pixCode.focus();
			pixCode.select();
			if (!document.execCommand('copy')) throw new Error('Selecione e copie o código Pix manualmente.');
		}
		copyMessage.textContent = 'Código Pix copiado.';
		copyMessage.className = 'form-message success';
	} catch (error) {
		copyMessage.textContent = error.message || 'Não foi possível copiar. Selecione o código Pix manualmente.';
		copyMessage.className = 'form-message error';
	}
});

document.querySelector('#finish-button').addEventListener('click', () => {
	form.hidden = true;
	progress.hidden = true;
	thankYouView.hidden = false;
	thankYouView.querySelector('h1').focus({ preventScroll: true });
});

document.querySelector('#new-review-button').addEventListener('click', () => {
	form.reset();
	form.hidden = false;
	progress.hidden = false;
	thankYouView.hidden = true;
	showStep(1);
});

loadEmployees();
