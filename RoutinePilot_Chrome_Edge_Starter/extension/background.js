const DB_NAME = 'RoutinePilotHttpCapture';
const DB_VERSION = 1;
const STORE_NAME = 'entries';
const MAX_POST_DATA_SIZE = 100 * 1024 * 1024;
const ROUTINE_SERVICE_URL = 'http://127.0.0.1:8765/observe';

let databasePromise;
let eventQueue = Promise.resolve();
const entryCache = new Map();

function openDatabase() {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'requestId' });
        }

      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return databasePromise;
}

async function databaseTransaction(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, mode);
    const store = transaction.objectStore(STORE_NAME);
    const request = operation(store);
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

async function getEntry(requestId) {
  if (entryCache.has(requestId)) {
    return entryCache.get(requestId);
  }
  const entry = await databaseTransaction('readonly', (store) => store.get(requestId));
  if (entry) {
    entryCache.set(requestId, entry);
  }
  return entry;
}

async function putEntry(entry) {
  entryCache.set(entry.requestId, entry);
  await databaseTransaction('readwrite', (store) => store.put(entry));
}

async function ensureEntry(requestId, tabId) {
  let entry = await getEntry(requestId);
  if (!entry) {
    entry = {
      requestId,
      tabId,
      createdAt: new Date().toISOString(),
      requests: [],
      requestExtra: [],
      responses: [],
      responseExtra: [],
      loadingFinished: [],
      loadingFailed: [],
      responseBody: null,
      responseBodyError: null
    };
    await putEntry(entry);
  }
  return entry;
}

async function clearCapture() {
  entryCache.clear();
  await databaseTransaction('readwrite', (store) => store.clear());
}

async function getEntries() {
  const entries = await databaseTransaction('readonly', (store) => store.getAll());
  return entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

async function countEntries() {
  return databaseTransaction('readonly', (store) => store.count());
}

function isHttpUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

function matchesUrlFilter(url, filter, invert = false) {
  if (!filter) {
    return true;
  }
  const matches = typeof url === 'string' && url.toLowerCase().includes(filter.toLowerCase());
  return invert ? !matches : matches;
}

function matchesMethodFilter(method, filter) {
  if (!filter || filter.includes('ALL')) {
    return true;
  }
  return typeof method === 'string' && filter.includes(method.toUpperCase());
}

async function getCaptureState() {
  return chrome.storage.session.get([
    'captureActive',
    'tabId',
    'tabUrl',
    'tabTitle',
    'startedAt',
    'captureError',
    'serviceError',
    'urlFilter',
    'urlFilterInvert',
    'methodFilter'
  ]);
}

async function setCaptureError(message) {
  await chrome.storage.session.set({ captureActive: false, captureError: message });
  console.error(message);
}

async function setServiceError(message) {
  await chrome.storage.session.set({ serviceError: message });
  console.error(message);
}

async function sendRequestToRoutineService(request) {
  try {
    const response = await fetch(ROUTINE_SERVICE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request)
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    await chrome.storage.session.set({ serviceError: '' });
  } catch (error) {
    await setServiceError(`Служба рутинных действий недоступна: ${error.message}`);
  }
}

async function handleDebuggerEvent(source, method, params) {
  const state = await getCaptureState();
  if (!state.captureActive || source.tabId !== state.tabId) {
    return;
  }

  const requestId = params.requestId;
  if (!requestId) {
    return;
  }

  if (method === 'Network.requestWillBeSent') {
    if (!isHttpUrl(params.request?.url)) {
      return;
    }
    const requestMatches = matchesUrlFilter(
      params.request.url,
      state.urlFilter,
      state.urlFilterInvert
    );
    const methodMatches = matchesMethodFilter(params.request.method, state.methodFilter);
    const redirectUrl = params.redirectResponse?.url;
    const redirectMatches = !redirectUrl || matchesUrlFilter(
      redirectUrl,
      state.urlFilter,
      state.urlFilterInvert
    );
    if (!requestMatches || !redirectMatches || !methodMatches) {
      return;
    }
    const entry = await ensureEntry(requestId, source.tabId);
    entry.requests.push({
      timestamp: params.timestamp,
      wallTime: params.wallTime,
      request: params.request,
      redirectResponse: params.redirectResponse || null
    });
    await putEntry(entry);
    await sendRequestToRoutineService(makeReplayRequest(params.request));
    return;
  }

  if (method === 'Network.requestWillBeSentExtraInfo') {
    if (!(await getEntry(requestId))) {
      return;
    }
    const entry = await ensureEntry(requestId, source.tabId);
    entry.requestExtra.push({
      timestamp: params.timestamp,
      headers: params.headers,
      associatedCookies: params.associatedCookies,
      clientSecurityState: params.clientSecurityState,
      connectTiming: params.connectTiming
    });
    await putEntry(entry);
    return;
  }

  if (method === 'Network.responseReceived') {
    if (!isHttpUrl(params.response?.url)) {
      return;
    }
    const entryExists = Boolean(await getEntry(requestId));
    if (!entryExists && !matchesUrlFilter(
      params.response.url,
      state.urlFilter,
      state.urlFilterInvert
    )) {
      return;
    }
    const entry = await ensureEntry(requestId, source.tabId);
    entry.responses.push({
      timestamp: params.timestamp,
      type: params.type,
      response: params.response
    });
    await putEntry(entry);
    return;
  }

  if (method === 'Network.responseReceivedExtraInfo') {
    if (!(await getEntry(requestId))) {
      return;
    }
    const entry = await ensureEntry(requestId, source.tabId);
    entry.responseExtra.push({
      timestamp: params.timestamp,
      statusCode: params.statusCode,
      headers: params.headers,
      headersText: params.headersText,
      blockedCookies: params.blockedCookies,
      resourceIPAddressSpace: params.resourceIPAddressSpace
    });
    await putEntry(entry);
    return;
  }

  if (method === 'Network.loadingFinished') {
    if (!(await getEntry(requestId))) {
      return;
    }
    const entry = await ensureEntry(requestId, source.tabId);
    entry.loadingFinished.push({
      timestamp: params.timestamp,
      encodedDataLength: params.encodedDataLength
    });
    await putEntry(entry);

    try {
      const body = await chrome.debugger.sendCommand(
        { tabId: source.tabId },
        'Network.getResponseBody',
        { requestId }
      );
      entry.responseBody = body;
      entry.responseBodyError = null;
    } catch (error) {
      entry.responseBody = null;
      entry.responseBodyError = error.message;
    }
    await putEntry(entry);
    return;
  }

  if (method === 'Network.loadingFailed') {
    if (!(await getEntry(requestId))) {
      return;
    }
    const entry = await ensureEntry(requestId, source.tabId);
    entry.loadingFailed.push({
      timestamp: params.timestamp,
      errorText: params.errorText,
      canceled: params.canceled,
      blockedReason: params.blockedReason,
      corsErrorStatus: params.corsErrorStatus,
      type: params.type
    });
    await putEntry(entry);
  }
}

function queueDebuggerEvent(source, method, params) {
  eventQueue = eventQueue
    .then(() => handleDebuggerEvent(source, method, params))
    .catch(async (error) => {
      await setCaptureError(`Ошибка обработки Network-события: ${error.message}`);
    });
}

async function startCapture(urlFilter, urlFilterInvert, methodFilter) {
  const state = await getCaptureState();
  if (state.captureActive) {
    await stopCapture();
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    throw new Error('Активная вкладка не найдена');
  }
  if (!isHttpUrl(tab.url)) {
    throw new Error('Отладчик не может подключиться к этой странице. Откройте HTTP/HTTPS-вкладку.');
  }

  await clearCapture();
  const normalizedFilter = typeof urlFilter === 'string'
    ? urlFilter.trim()
    : '';
  const normalizedMethodFilter = Array.isArray(methodFilter)
    ? methodFilter.map((item) => item.trim().toUpperCase()).filter(Boolean)
    : ['PATCH'];
  await chrome.storage.session.set({
    captureActive: false,
    tabId: tab.id,
    tabUrl: tab.url,
    tabTitle: tab.title || '',
    startedAt: Date.now(),
    captureError: '',
    serviceError: '',
    urlFilter: normalizedFilter,
    urlFilterInvert: Boolean(urlFilterInvert),
    methodFilter: normalizedMethodFilter.length ? normalizedMethodFilter : ['PATCH']
  });

  try {
    await chrome.debugger.attach({ tabId: tab.id }, '1.3');
    await chrome.debugger.sendCommand(
      { tabId: tab.id },
      'Network.enable',
      { maxPostDataSize: MAX_POST_DATA_SIZE }
    );
    await chrome.debugger.sendCommand(
      { tabId: tab.id },
      'Network.setCacheDisabled',
      { cacheDisabled: true }
    );
    await chrome.storage.session.set({ captureActive: true });
  } catch (error) {
    try {
      await chrome.debugger.detach({ tabId: tab.id });
    } catch (_) {
      // The debugger may not have attached yet.
    }
    await setCaptureError(`Не удалось начать запись: ${error.message}`);
    throw error;
  }

  return {
    ok: true,
    tabId: tab.id,
    tabUrl: tab.url,
    tabTitle: tab.title || ''
  };
}

async function stopCapture() {
  const state = await getCaptureState();
  if (!state.tabId) {
    await chrome.storage.session.set({ captureActive: false, captureError: '' });
    return { ok: true };
  }

  await chrome.storage.session.set({ captureActive: false, captureError: '' });
  try {
    await chrome.debugger.detach({ tabId: state.tabId });
  } catch (error) {
    if (!error.message.includes('not attached')) {
      throw error;
    }
  }
  return { ok: true };
}

async function getStatus() {
  const [state, count] = await Promise.all([getCaptureState(), countEntries()]);
  return {
    ok: true,
    active: Boolean(state.captureActive),
    tabId: state.tabId,
    tabUrl: state.tabUrl,
    tabTitle: state.tabTitle,
    startedAt: state.startedAt,
    captureError: state.captureError || '',
    serviceError: state.serviceError || '',
    urlFilter: state.urlFilter || '',
    urlFilterInvert: Boolean(state.urlFilterInvert),
    methodFilter: state.methodFilter || ['PATCH'],
    count
  };
}

function isTransientKey(key) {
  const normalized = String(key).toLowerCase().replace(/[\s-]+/g, '_');
  return /^(?:tm|timestamp|created_?at|updated_?at|expires?|expiry|nonce|signature|sig)$/.test(normalized)
    || /(?:^|_)(?:auth(?:entication|orization)?|password|secret|credential|cookie|session|token|api_?key)(?:_|$)/.test(normalized);
}

function sanitizePayload(value) {
  if (Array.isArray(value)) {
    return value.map(sanitizePayload);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !isTransientKey(key))
        .map(([key, item]) => [key, sanitizePayload(item)])
    );
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object') {
        return sanitizePayload(parsed);
      }
    } catch (_) {
      // Keep plain-text payloads as-is.
    }
  }
  return value;
}

function sanitizePostData(postData) {
  if (typeof postData !== 'string') {
    return undefined;
  }
  try {
    return sanitizePayload(JSON.parse(postData));
  } catch (_) {
    return postData;
  }
}

function sanitizeUrl(url) {
  if (typeof url !== 'string') {
    return url;
  }
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (isTransientKey(key) || /^(?:nocache|cachebuster)$/i.test(key)) {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.toString();
  } catch (_) {
    return url;
  }
}

function sanitizeHeaders(headers) {
  if (!headers || typeof headers !== 'object') {
    return {};
  }
  return Object.fromEntries(
    Object.entries(headers)
      .filter(([key]) => !isTransientKey(key))
  );
}

function makeReplayRequest(request) {
  if (!request) {
    return null;
  }
  const replayRequest = {
    method: request.method,
    url: sanitizeUrl(request.url),
    headers: sanitizeHeaders(request.headers)
  };
  const postData = sanitizePostData(request.postData);
  if (postData !== undefined) {
    replayRequest.postData = postData;
  }
  return replayRequest;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const handle = async () => {
    if (message.type === 'startCapture') {
      return startCapture(message.urlFilter, message.urlFilterInvert, message.methodFilter);
    }
    if (message.type === 'stopCapture') {
      return stopCapture();
    }
    if (message.type === 'status') {
      return getStatus();
    }
    if (message.type === 'clearCapture') {
      await clearCapture();
      return { ok: true };
    }
    throw new Error(`Неизвестный тип сообщения: ${message.type}`);
  };

  handle()
    .then(sendResponse)
    .catch((error) => sendResponse({ ok: false, error: error.message }));
  return true;
});

chrome.debugger.onEvent.addListener((source, method, params) => {
  queueDebuggerEvent(source, method, params);
});

chrome.debugger.onDetach.addListener(async (source, reason) => {
  const state = await getCaptureState();
  if (state.captureActive && source.tabId === state.tabId) {
    await setCaptureError(`Отладчик отключён: ${reason}`);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await getCaptureState();
  if (state.captureActive && tabId === state.tabId) {
    await setCaptureError('Вкладка записи закрыта');
  }
});
