const $ = (id) => document.getElementById(id);

async function send(message) {
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.ok) {
    throw new Error(response?.error || 'Неизвестная ошибка расширения');
  }
  return response;
}

function setStatus(text, isError = false) {
  $('status').textContent = text;
  $('status').style.color = isError ? '#a33' : '#26312d';
}

async function refreshStatus() {
  try {
    const response = await send({ type: 'status' });
    const capture = response.active
      ? `Запись активна: ${response.tabUrl || `вкладка ${response.tabId}`}`
      : 'Запись остановлена';
    const error = response.captureError ? `\nОшибка: ${response.captureError}` : '';
    const serviceError = response.serviceError ? `\nСлужба: ${response.serviceError}` : '';
    const filter = response.urlFilter
      ? `\nФильтр URL: ${response.urlFilterInvert ? 'исключить ' : ''}${response.urlFilter}`
      : '\nФильтр URL: выключен';
    const method = `\nМетоды: ${(response.methodFilter || ['PATCH']).join(', ')}`;
    setStatus(`${capture}\nЗаписей: ${response.count}${filter}${method}${error}${serviceError}`, Boolean(response.captureError || response.serviceError));
  } catch (error) {
    setStatus(error.message, true);
  }
}

$('start').onclick = async () => {
  if (!$('consent').checked) {
    setStatus('Нужно дать согласие на запись', true);
    return;
  }

  try {
    const response = await send({
      type: 'startCapture',
      urlFilter: $('urlFilter').value,
      urlFilterInvert: $('urlFilterInvert').checked,
      methodFilter: [...document.querySelectorAll('input[name="methodFilter"]:checked')]
        .map((input) => input.value)
    });
    setStatus(`Запись активна: ${response.tabUrl || `вкладка ${response.tabId}`}`);
    await refreshStatus();
  } catch (error) {
    setStatus(error.message, true);
  }
};

$('stop').onclick = async () => {
  try {
    await send({ type: 'stopCapture' });
    await refreshStatus();
  } catch (error) {
    setStatus(error.message, true);
  }
};

$('clear').onclick = async () => {
  try {
    await send({ type: 'clearCapture' });
    await refreshStatus();
  } catch (error) {
    setStatus(error.message, true);
  }
};

refreshStatus();
