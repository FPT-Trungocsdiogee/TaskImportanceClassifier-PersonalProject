/**
 * Đăng nhập bằng tài khoản Google và gửi công việc lên Google Calendar kèm các mốc nhắc nhở.
 * Samsung Calendar đồng bộ với tài khoản Google nên nhắc nhở sẽ hiện trên điện thoại.
 *
 * Dùng Google Identity Services (token client), không cần backend.
 */
import { GOOGLE_CLIENT_ID } from '../config';
import type { CalendarInfo, GoogleAccount, Settings, Task } from '../types';
import { classify, isDone } from '../utils/classify';
import { QUADRANTS } from '../utils/quadrants';
import { eventDescription, eventReminders, eventSummary, eventTimes } from '../utils/calendarEvent';
import { formatUtc } from '../utils/ics';

declare global {
  interface Window {
    google?: any;
  }
}

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const SCOPE_EVENTS = 'https://www.googleapis.com/auth/calendar.events';
const SCOPE_CALENDAR_LIST = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const SCOPES = ['openid', 'email', 'profile', SCOPE_EVENTS, SCOPE_CALENDAR_LIST].join(' ');
const API = 'https://www.googleapis.com/calendar/v3';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';

let gisPromise: Promise<void> | null = null;
let token: { value: string; expiresAt: number } | null = null;

/** Client ID trong config.ts được ưu tiên; nếu trống thì dùng ô nhập trong Cài đặt */
export function resolveClientId(settings: Settings): string {
  return (GOOGLE_CLIENT_ID || settings.googleClientId).trim();
}

export function isClientIdBuiltIn(): boolean {
  return Boolean(GOOGLE_CLIENT_ID.trim());
}

export function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = GIS_SRC;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        gisPromise = null;
        reject(new Error('Không tải được thư viện đăng nhập Google. Kiểm tra kết nối mạng.'));
      };
      document.head.appendChild(script);
    });
  }
  return gisPromise;
}

export function hasValidToken(): boolean {
  return token !== null && token.expiresAt - 60_000 > Date.now();
}

/**
 * Mở cửa sổ đăng nhập Google.
 * hint = email đã đăng nhập trước đó: Google chọn sẵn tài khoản, thường đóng ngay mà không hỏi lại.
 * Không có hint: cho người dùng chọn tài khoản.
 */
async function requestToken(clientId: string, hint?: string): Promise<string> {
  if (!clientId) throw new Error('App chưa được cấu hình Google Client ID.');
  await loadGis();
  return new Promise((resolve, reject) => {
    const oauth2 = window.google.accounts.oauth2;
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      include_granted_scopes: true,
      ...(hint ? { hint } : {}),
      callback: (resp: any) => {
        if (resp.error) {
          reject(new Error(`Google từ chối: ${resp.error_description || resp.error}`));
          return;
        }
        if (!oauth2.hasGrantedAllScopes(resp, SCOPE_EVENTS)) {
          reject(
            new Error('Bạn chưa cho phép app quản lý sự kiện Google Calendar. Hãy đăng nhập lại và tích vào quyền Lịch.')
          );
          return;
        }
        token = {
          value: resp.access_token,
          expiresAt: Date.now() + Number(resp.expires_in || 3600) * 1000,
        };
        resolve(token.value);
      },
      error_callback: (err: any) => {
        const reason =
          err?.type === 'popup_closed'
            ? 'Cửa sổ đăng nhập đã bị đóng.'
            : err?.type === 'popup_failed_to_open'
              ? 'Trình duyệt chặn cửa sổ đăng nhập. Hãy cho phép popup cho trang này.'
              : err?.message || 'Không đăng nhập được Google.';
        reject(new Error(reason));
      },
    });
    client.requestAccessToken({ prompt: hint ? '' : 'select_account' });
  });
}

/**
 * Lấy access token. interactive = false thì chỉ dùng token còn hạn (không mở cửa sổ),
 * dùng cho đồng bộ ngầm khi người dùng tích checklist.
 */
export async function getAccessToken(clientId: string, interactive: boolean, hint?: string): Promise<string> {
  if (hasValidToken()) return token!.value;
  if (!interactive) throw new Error('Phiên đăng nhập Google đã hết hạn.');
  return requestToken(clientId, hint);
}

async function apiFetch(url: string, accessToken: string, init: RequestInit = {}): Promise<Response> {
  const resp = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  if (resp.status === 401) token = null;
  return resp;
}

async function errorText(resp: Response): Promise<string> {
  try {
    const body = await resp.json();
    return body?.error?.message || `HTTP ${resp.status}`;
  } catch {
    return `HTTP ${resp.status}`;
  }
}

/** Các lịch tài khoản được phép ghi. Rỗng = tài khoản không dùng được Google Calendar. */
async function fetchWritableCalendars(accessToken: string): Promise<CalendarInfo[]> {
  const resp = await apiFetch(`${API}/users/me/calendarList?minAccessRole=writer&maxResults=250`, accessToken);
  // Tài khoản Workspace bị tắt dịch vụ Lịch trả về 403/404
  if (resp.status === 403 || resp.status === 404) return [];
  if (!resp.ok) throw new Error(`Không đọc được danh sách lịch: ${await errorText(resp)}`);
  const body = await resp.json();
  const items: any[] = body.items || [];
  return items
    .map((c) => ({
      id: c.primary ? 'primary' : (c.id as string),
      summary: (c.summaryOverride || c.summary || c.id) as string,
      primary: Boolean(c.primary),
      color: c.backgroundColor as string | undefined,
    }))
    .sort((a, b) => Number(b.primary) - Number(a.primary) || a.summary.localeCompare(b.summary, 'vi'));
}

/** Đăng nhập (hoặc đăng nhập lại) và kiểm tra tài khoản có Google Calendar hay không */
export async function signIn(clientId: string, hint?: string): Promise<GoogleAccount> {
  token = null;
  const accessToken = await requestToken(clientId, hint);
  const userResp = await apiFetch(USERINFO_URL, accessToken);
  if (!userResp.ok) throw new Error(`Không đọc được thông tin tài khoản: ${await errorText(userResp)}`);
  const user = await userResp.json();
  const calendars = await fetchWritableCalendars(accessToken);
  return {
    email: user.email,
    name: user.name || user.email,
    picture: user.picture,
    calendars,
  };
}

export function signOut(): void {
  if (token && window.google?.accounts?.oauth2) {
    window.google.accounts.oauth2.revoke(token.value, () => {});
  }
  token = null;
}

export function buildEvent(task: Task, settings: Settings, now = Date.now()) {
  const { start, end } = eventTimes(task);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const quadrant = QUADRANTS[classify(task, settings, now)];
  return {
    summary: eventSummary(task),
    description: eventDescription(task, settings, now),
    start: { dateTime: start.toISOString(), timeZone },
    end: { dateTime: end.toISOString(), timeZone },
    colorId: isDone(task) ? '2' : quadrant.calendarColorId,
    reminders: {
      useDefault: false,
      overrides: eventReminders(task, settings).map((minutes) => ({ method: 'popup', minutes })),
    },
  };
}

const eventsUrl = (calendarId: string) => `${API}/calendars/${encodeURIComponent(calendarId)}/events`;

/**
 * Tạo mới hoặc cập nhật sự kiện trong lịch đang chọn.
 * Nếu người dùng đã đổi sang lịch khác, sự kiện cũ được chuyển sang lịch mới.
 */
export async function upsertEvent(
  task: Task,
  settings: Settings,
  interactive: boolean,
  hint?: string
): Promise<{ eventId: string; calendarId: string }> {
  const accessToken = await getAccessToken(resolveClientId(settings), interactive, hint);
  const target = settings.calendarId || 'primary';
  const body = JSON.stringify(buildEvent(task, settings));

  if (task.calendarEventId) {
    const id = encodeURIComponent(task.calendarEventId);
    let current = task.calendarId || 'primary';
    let exists = true;

    if (current !== target) {
      const moved = await apiFetch(
        `${eventsUrl(current)}/${id}/move?destination=${encodeURIComponent(target)}`,
        accessToken,
        { method: 'POST' }
      );
      if (moved.ok) current = target;
      else if (moved.status === 404 || moved.status === 410) exists = false;
      else throw new Error(`Không chuyển được sự kiện sang lịch mới: ${await errorText(moved)}`);
    }

    if (exists) {
      const resp = await apiFetch(`${eventsUrl(current)}/${id}`, accessToken, { method: 'PATCH', body });
      if (resp.ok) return { eventId: task.calendarEventId, calendarId: current };
      // Sự kiện đã bị xoá trên lịch: tạo lại
      if (resp.status !== 404 && resp.status !== 410) {
        throw new Error(`Không cập nhật được lịch: ${await errorText(resp)}`);
      }
    }
  }

  const resp = await apiFetch(eventsUrl(target), accessToken, { method: 'POST', body });
  if (!resp.ok) throw new Error(`Không tạo được sự kiện: ${await errorText(resp)}`);
  const created = await resp.json();
  return { eventId: created.id as string, calendarId: target };
}

export async function deleteEvent(task: Task, settings: Settings, hint?: string): Promise<void> {
  if (!task.calendarEventId) return;
  const accessToken = await getAccessToken(resolveClientId(settings), true, hint);
  const resp = await apiFetch(
    `${eventsUrl(task.calendarId || 'primary')}/${encodeURIComponent(task.calendarEventId)}`,
    accessToken,
    { method: 'DELETE' }
  );
  if (!resp.ok && resp.status !== 404 && resp.status !== 410) {
    throw new Error(`Không xoá được sự kiện: ${await errorText(resp)}`);
  }
}

/**
 * Link "Thêm vào Google Calendar" không cần đăng nhập.
 * Nhược điểm: dùng nhắc nhở mặc định của lịch, không đặt được các mốc riêng.
 */
export function templateUrl(task: Task, settings: Settings): string {
  const { start, end } = eventTimes(task);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: eventSummary(task),
    dates: `${formatUtc(start)}/${formatUtc(end)}`,
    details: eventDescription(task, settings, Date.now()),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
