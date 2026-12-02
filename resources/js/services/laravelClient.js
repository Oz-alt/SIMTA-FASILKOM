/**
 * Laravel MySQL Backend Client Adapter for SIMONITA FASILKOM.
 * Replaces direct Supabase PostgREST, RPC, and Storage client calls with
 * stateless Laravel JSON endpoints (`/api/simta/*`) suited for Rumahweb shared hosting.
 */

const buildQueryHeaders = (isJson = true) => {
  const headers = {
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (isJson) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
};

const DEFAULT_QUERY_TIMEOUT_MS = 12000;
const IDLE_KEEPALIVE_THRESHOLD_MS = 4500;
const POST_WRITE_POLL_COOLDOWN_MS = 1500;

let activeWriteMutationCount = 0;
let lastApiActivityAtMs = 0;
let lastWriteCompletedAtMs = 0;

export const hasActiveWriteMutation = () =>
  activeWriteMutationCount > 0 ||
  (lastWriteCompletedAtMs > 0 && (Date.now() - lastWriteCompletedAtMs) < POST_WRITE_POLL_COOLDOWN_MS);

const runTrackedWrite = async (task) => {
  activeWriteMutationCount += 1;
  try {
    return await task();
  } finally {
    activeWriteMutationCount = Math.max(0, activeWriteMutationCount - 1);
    lastWriteCompletedAtMs = Date.now();
  }
};

const prewarmConnectionIfIdle = async () => {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof fetch !== 'function'
  ) {
    return;
  }

  const now = Date.now();
  if (lastApiActivityAtMs > 0 && (now - lastApiActivityAtMs) < IDLE_KEEPALIVE_THRESHOLD_MS) {
    return;
  }

  let controller = null;
  let timerId = null;
  try {
    controller = typeof AbortController === 'function' ? new AbortController() : null;
    if (controller) {
      timerId = setTimeout(() => controller.abort(), 3000);
    }
    await fetch(`/up?_w=${now}`, {
      method: 'GET',
      headers: {
        Accept: 'text/html',
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'same-origin',
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    lastApiActivityAtMs = Date.now();
  } catch {
    // Abaikan kegagalan pre-warm agar request mutasi utama tetap berjalan.
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
};

const buildRetryUrl = (baseUrl, attempt) => {
  if (attempt <= 0) {
    return baseUrl;
  }
  const separator = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${separator}_r=${attempt}&_t=${Date.now()}`;
};

const parsePostApiResponse = (status, ok, rawText) => {
  let json = null;
  if (rawText) {
    try {
      json = JSON.parse(rawText);
    } catch {
      json = null;
    }
  }

  if (!ok) {
    const strippedText = rawText
      ? rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)
      : '';
    const errObj = json?.error || {
      status,
      message: json?.message || strippedText || `HTTP ${status}`,
    };
    if (typeof errObj === 'object' && errObj !== null && !errObj.status) {
      errObj.status = status;
    }

    const isTransientHttp =
      status === 408 ||
      status === 429 ||
      status === 502 ||
      status === 503 ||
      status === 504 ||
      (status >= 500 && !json);

    return {
      ok: false,
      isTransientHttp,
      result: { data: null, error: errObj },
    };
  }

  if (json && typeof json === 'object' && ('data' in json || 'error' in json)) {
    return {
      ok: true,
      isTransientHttp: false,
      result: {
        data: json.data ?? null,
        error: json.error ?? null,
        ...(json.versions && typeof json.versions === 'object' ? { versions: json.versions } : {}),
      },
    };
  }

  return {
    ok: true,
    isTransientHttp: false,
    result: { data: json, error: null },
  };
};

const sendViaFetch = async ({
  url,
  method = 'POST',
  headers,
  bodyText = null,
  timeoutMs = DEFAULT_QUERY_TIMEOUT_MS,
}) => {
  if (typeof fetch !== 'function') {
    throw new TypeError('Fetch API tidak tersedia.');
  }

  let timeoutId = null;
  try {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    if (controller) {
      timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    }

    const fetchOptions = {
      method,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    };
    if (bodyText !== null && method !== 'GET' && method !== 'HEAD') {
      fetchOptions.body = bodyText;
    }

    const response = await fetch(url, fetchOptions);
    lastApiActivityAtMs = Date.now();

    const rawText = await response.text().catch(() => '');
    return {
      status: response.status,
      ok: response.ok,
      rawText,
    };
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
};

const sendViaXhr = ({
  url,
  method = 'POST',
  headers,
  bodyText = null,
  timeoutMs = DEFAULT_QUERY_TIMEOUT_MS,
}) =>
  new Promise((resolve, reject) => {
    if (typeof XMLHttpRequest !== 'function') {
      reject(new TypeError('XMLHttpRequest tidak tersedia.'));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.withCredentials = true;
    xhr.timeout = timeoutMs;

    if (headers && typeof headers === 'object') {
      Object.entries(headers).forEach(([key, value]) => {
        try {
          if (key && value !== undefined && value !== null) {
            xhr.setRequestHeader(key, String(value));
          }
        } catch {
          // Abaikan header yang dilarang disetel browser
        }
      });
    }

    xhr.onload = () => {
      if (xhr.status === 0) {
        reject(new TypeError('Failed to fetch'));
        return;
      }
      lastApiActivityAtMs = Date.now();
      resolve({
        status: xhr.status,
        ok: xhr.status >= 200 && xhr.status < 300,
        rawText: typeof xhr.responseText === 'string' ? xhr.responseText : '',
      });
    };

    xhr.ontimeout = () => {
      const timeoutErr = new Error('Request timeout');
      timeoutErr.name = 'AbortError';
      reject(timeoutErr);
    };

    xhr.onerror = () => {
      reject(new TypeError('Failed to fetch'));
    };

    xhr.onabort = () => {
      const abortErr = new Error('Request aborted');
      abortErr.name = 'AbortError';
      reject(abortErr);
    };

    try {
      xhr.send(method === 'GET' || method === 'HEAD' ? null : bodyText);
    } catch (err) {
      reject(err);
    }
  });

const executePostWithRetry = async ({
  url,
  method = 'POST',
  headers,
  bodyText = null,
  maxAttempts,
  timeoutMs = DEFAULT_QUERY_TIMEOUT_MS,
  attemptTimeoutsMs = null,
  retryOnTimeout = false,
  preferXhrFirst = false,
}) => {
  const hasFetch = typeof fetch === 'function';
  const hasXhr = typeof XMLHttpRequest === 'function';

  if (!hasFetch && !hasXhr) {
    return { data: null, error: { message: 'Fetch API tidak tersedia.' } };
  }

  let forceXhrFallback = (!hasFetch || preferXhrFirst) && hasXhr;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const requestUrl = buildRetryUrl(url, attempt);
    const attemptTimeoutMs =
      Array.isArray(attemptTimeoutsMs) && Number.isFinite(attemptTimeoutsMs[attempt])
        ? attemptTimeoutsMs[attempt]
        : timeoutMs;
    const useXhr = hasXhr && (preferXhrFirst ? forceXhrFallback : (forceXhrFallback || (attempt >= 1 && attempt % 2 === 1)));

    try {
      const rawResponse = useXhr
        ? await sendViaXhr({ url: requestUrl, method, headers, bodyText, timeoutMs: attemptTimeoutMs })
        : await sendViaFetch({ url: requestUrl, method, headers, bodyText, timeoutMs: attemptTimeoutMs });

      const parsed = parsePostApiResponse(rawResponse.status, rawResponse.ok, rawResponse.rawText);

      if (!parsed.ok && parsed.isTransientHttp && attempt < maxAttempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
        continue;
      }

      return parsed.result;
    } catch (err) {
      const isAbort = err?.name === 'AbortError';
      const switchedToXhr = !useXhr && hasXhr;
      const switchedFromXhr = useXhr && preferXhrFirst && hasFetch;
      if (switchedToXhr) {
        forceXhrFallback = true;
      } else if (switchedFromXhr) {
        forceXhrFallback = false;
      }

      const canRetryError = !isAbort || retryOnTimeout;
      if (canRetryError && attempt < maxAttempts - 1) {
        const delayMs = isAbort ? 250 : (switchedToXhr || switchedFromXhr ? 450 : 1200 * (attempt + 1));
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }

      return {
        data: null,
        error: {
          code: isAbort ? 'ETIMEDOUT' : 'ENETUNREACH',
          message: isAbort
            ? `Koneksi ke server database timeout (>${Math.round(attemptTimeoutMs / 1000)} detik).`
            : (err?.message || 'Koneksi ke server Laravel gagal.'),
        },
      };
    }
  }

  return {
    data: null,
    error: { message: 'Koneksi ke server Laravel gagal.' },
  };
};

// Batasi konkurensi query READ (select) per tab agar halaman tidak membanjiri
// PHP worker shared hosting dengan 10+ request sekaligus; operasi WRITE tetap prioritas.
const MAX_CONCURRENT_SELECTS = 2;
let activeSelectCount = 0;
const pendingSelectQueue = [];

const runWithSelectConcurrency = async (action, task) => {
  if (action !== 'select' || typeof window === 'undefined') {
    return task();
  }

  if (activeSelectCount >= MAX_CONCURRENT_SELECTS) {
    await new Promise((resolve) => {
      pendingSelectQueue.push(resolve);
    });
  }

  activeSelectCount += 1;
  try {
    return await task();
  } finally {
    activeSelectCount = Math.max(0, activeSelectCount - 1);
    const nextResolve = pendingSelectQueue.shift();
    if (nextResolve) {
      nextResolve();
    }
  }
};

class LaravelQueryBuilder {
  constructor(tableName) {
    this._table = tableName;
    this._action = 'select';
    this._columns = '*';
    this._filters = [];
    this._order = [];
    this._limit = null;
    this._single = false;
    this._maybeSingle = false;
    this._payload = null;
    this._onConflict = null;
    this._returning = null;
    this._executionPromise = null;
  }

  select(columns = '*') {
    if (this._action === 'insert' || this._action === 'update' || this._action === 'upsert') {
      this._returning = true;
      this._columns = typeof columns === 'string' && columns.trim() ? columns : '*';
    } else {
      this._action = 'select';
      this._columns = typeof columns === 'string' && columns.trim() ? columns : '*';
    }
    return this;
  }

  insert(payload) {
    this._action = 'insert';
    this._payload = payload;
    return this;
  }

  update(payload) {
    this._action = 'update';
    this._payload = payload;
    return this;
  }

  upsert(payload, options = {}) {
    this._action = 'upsert';
    this._payload = payload;
    this._onConflict = options?.onConflict || null;
    return this;
  }

  delete() {
    this._action = 'delete';
    return this;
  }

  eq(column, value) {
    this._filters.push({ type: 'eq', column, value });
    return this;
  }

  in(column, values) {
    this._filters.push({ type: 'in', column, value: Array.isArray(values) ? values : [] });
    return this;
  }

  or(expression) {
    if (expression) {
      this._filters.push({ type: 'or', expression: String(expression) });
    }
    return this;
  }

  order(column, options = {}) {
    if (column) {
      this._order.push({
        column,
        ascending: options?.ascending !== false,
      });
    }
    return this;
  }

  limit(count) {
    const parsed = Number(count);
    if (Number.isFinite(parsed) && parsed > 0) {
      this._limit = Math.floor(parsed);
    }
    return this;
  }

  single() {
    this._single = true;
    this._maybeSingle = false;
    if (this._returning === null && this._action !== 'select') {
      this._returning = true;
    }
    return this;
  }

  maybeSingle() {
    this._maybeSingle = true;
    this._single = false;
    if (this._returning === null && this._action !== 'select') {
      this._returning = true;
    }
    return this;
  }

  async _execute() {
    if (
      typeof window === 'undefined' &&
      typeof fetch !== 'function' &&
      typeof XMLHttpRequest !== 'function'
    ) {
      return { data: null, error: { message: 'Fetch API tidak tersedia.' } };
    }

    const body = {
      table: this._table,
      action: this._action,
      columns: this._columns,
      filters: this._filters,
      order: this._order,
      limit: this._limit,
      single: this._single,
      maybeSingle: this._maybeSingle,
      payload: this._payload,
      onConflict: this._onConflict,
      returning: this._returning !== null ? this._returning : this._action === 'select',
    };

    const isWriteRetryable = this._action === 'update' || this._action === 'upsert';
    const isRead = this._action === 'select';
    const maxAttempts = isWriteRetryable || isRead ? 2 : 1;

    const executeQuery = () =>
      executePostWithRetry({
        url: '/api/simta/query',
        headers: buildQueryHeaders(true),
        bodyText: JSON.stringify(body),
        maxAttempts,
        timeoutMs: DEFAULT_QUERY_TIMEOUT_MS,
        ...(maxAttempts > 1 ? { attemptTimeoutsMs: [8000, 10000], retryOnTimeout: true } : {}),
      });

    if (!isRead) {
      return runTrackedWrite(async () => {
        await prewarmConnectionIfIdle();
        return executeQuery();
      });
    }

    return runWithSelectConcurrency(this._action, executeQuery);
  }

  then(onFulfilled, onRejected) {
    if (!this._executionPromise) {
      this._executionPromise = this._execute();
    }
    return this._executionPromise.then(onFulfilled, onRejected);
  }

  catch(onRejected) {
    return this.then(undefined, onRejected);
  }
}

export const laravelClient = {
  from(tableName) {
    return new LaravelQueryBuilder(tableName);
  },

  async bootstrap(tables = [], options = {}) {
    const params = new URLSearchParams();
    if (Array.isArray(tables) && tables.length > 0) {
      params.set('tables', tables.join(','));
    }
    if (options?.role) {
      params.set('role', String(options.role).trim().toLowerCase());
    }
    if (options?.nim) {
      params.set('nim', String(options.nim).trim());
    }
    const queryString = params.toString();
    const query = queryString ? `?${queryString}` : '';
    return executePostWithRetry({
      url: `/api/simta/bootstrap${query}`,
      method: 'GET',
      headers: buildQueryHeaders(false),
      bodyText: null,
      maxAttempts: 2,
      timeoutMs: DEFAULT_QUERY_TIMEOUT_MS,
    });
  },

  async reviewConsultationDirect(consultationId, payload = {}) {
    return runTrackedWrite(async () => {
      await prewarmConnectionIfIdle();
      return executePostWithRetry({
        url: `/api/simta/consultations/${encodeURIComponent(String(consultationId || ''))}/review`,
        method: 'POST',
        headers: buildQueryHeaders(true),
        bodyText: JSON.stringify(payload || {}),
        maxAttempts: 2,
        timeoutMs: 10000,
        attemptTimeoutsMs: [8000, 10000],
        retryOnTimeout: true,
        preferXhrFirst: true,
      });
    });
  },

  async rpc(functionName, params = {}) {
    try {
      const response = await fetch(`/api/simta/rpc/${encodeURIComponent(functionName)}`, {
        method: 'POST',
        headers: buildQueryHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify(params || {}),
      });

      const json = await response.json().catch(() => null);

      if (!response.ok) {
        return {
          data: null,
          error: json?.error || { message: json?.message || `HTTP ${response.status}` },
        };
      }

      return {
        data: json?.data ?? null,
        error: json?.error ?? null,
      };
    } catch (err) {
      return {
        data: null,
        error: { message: err?.message || 'Gagal menghubungi endpoint RPC Laravel.' },
      };
    }
  },

  storage: {
    from(bucketName) {
      return {
        async upload(filePath, file) {
          try {
            const formData = new FormData();
            formData.append('bucket', bucketName);
            formData.append('path', String(filePath || '').replace(/^\/+/, ''));
            formData.append('file', file);

            const response = await fetch('/api/simta/storage/upload', {
              method: 'POST',
              headers: buildQueryHeaders(false),
              credentials: 'same-origin',
              body: formData,
            });

            const json = await response.json().catch(() => null);
            if (!response.ok || json?.error) {
              return {
                data: null,
                error: json?.error || { message: json?.message || `Upload gagal (HTTP ${response.status})` },
              };
            }

            return { data: json?.data ?? null, error: null };
          } catch (err) {
            return {
              data: null,
              error: { message: err?.message || 'Gagal mengunggah berkas ke server.' },
            };
          }
        },

        getPublicUrl(filePath) {
          const cleanPath = String(filePath || '')
            .replace(/^\/+/, '')
            .split('/')
            .filter(Boolean)
            .map((segment) => encodeURIComponent(segment))
            .join('/');
          return {
            data: {
              publicUrl: `/api/simta/storage/${encodeURIComponent(bucketName)}/${cleanPath}`,
            },
          };
        },
      };
    },
  },

  // Compatibility stubs so legacy channel/auth calls never throw if invoked unexpectedly.
  channel() {
    const noopChannel = {
      on() {
        return noopChannel;
      },
      subscribe(cb) {
        if (typeof cb === 'function') cb('CLOSED');
        return noopChannel;
      },
      async send() {
        return 'ok';
      },
    };
    return noopChannel;
  },

  getChannels() {
    return [];
  },

  removeChannel() {
    return Promise.resolve('ok');
  },

  auth: {
    async getSession() {
      return { data: { session: null }, error: null };
    },
    onAuthStateChange() {
      return { data: { subscription: { unsubscribe: () => {} } } };
    },
    async signInWithPassword() {
      return { data: { user: null, session: null }, error: null };
    },
    async signUp() {
      return { data: { user: null, session: null }, error: null };
    },
    async signOut() {
      return { error: null };
    },
    async updateUser() {
      return { data: { user: null }, error: null };
    },
  },
};
