const MESSAGES: Record<string, string> = {
  no_room_time_overlap: '這個時段剛剛被訂走或停用了，請換一個時段或場地。',
  PAST_TIME: '這個時段已經結束，不能預約或修改。',
  ROOM_UNAVAILABLE: '這個場地目前停用。',
  NOT_IN_USE: '只有正在使用中的預約可以提前結束。',
  NOT_OWNER: '只有預約人或管理員可以操作這筆預約。',
  NOT_FOUND: '找不到這筆資料，可能已經被更動，請重新整理。',
  KEY_ALREADY_YOURS: '這把鑰匙已經登記在您名下。',
  NO_KEY: '這個場地不需要鑰匙。',
  DOMAIN_NOT_ALLOWED: '請使用公司的 Google 帳號登入。',
  ACCOUNT_DISABLED: '您的帳號已停用，請聯絡管理員。',
  ADMIN_ONLY: '這個功能只有管理員可以使用。',
  CANNOT_CHANGE_SELF: '不能變更自己的權限或停用自己。',
  REASON_REQUIRED: '請填寫停用原因。',
  BAD_EMAIL: '受邀者的信箱格式不正確，請檢查後再送出。',
  TOO_MANY_ATTENDEES: '受邀者最多 100 位。',
  MAIL_NOT_CONNECTED: '請先貼上寄信程式產生的驗證碼。',
  mail_settings_key_hash_check: '驗證碼格式不對，請貼上寄信程式紀錄裡的 64 碼。',
  CALENDAR_NOT_CONNECTED: '日曆同步程式還沒有回應，請先在 Google Apps Script 執行 setup 並同意授權。',
  MAIL_DEMO: '試用模式不會寄信，也不會同步日曆。',
  BAD_IMAGE_URL: '圖片網址必須以 https:// 開頭。',
  BAD_CONTACTS: '通訊錄一次可匯入 1 到 5000 筆。',
  announcements_valid_period: '公告的結束時間必須晚於開始時間。',
  announcements_title_check: '公告標題請填 1 到 200 個字。',
  IMPORT_FILE: '讀不懂這個檔案，請使用範本並存成 .xlsx。',
  IMPORT_EMPTY: '檔案裡沒有預約資料。',
  IMPORT_TOO_MANY: '一次最多匯入 500 筆，請分成幾個檔案。',
  occurrences_valid_period: '結束時間必須晚於開始時間。',
  bookings_title_check: '主題請填 1 到 200 個字。',
  bookings_description_check: '說明請勿超過 2000 個字。',
};

/** 把資料庫錯誤轉成使用者看得懂的說明。 */
export function explain(error: unknown): string {
  const raw = error instanceof Error ? error.message
    : String((error as { message?: unknown } | null)?.message ?? error);
  const code = Object.keys(MESSAGES).find((key) => raw.includes(key));
  if (code) return MESSAGES[code];
  if (/fetch|network/i.test(raw)) return '連線失敗，請檢查網路後再試一次。';
  return `操作沒有完成：${raw}`;
}

export const hasCode = (error: unknown, code: string) =>
  String((error as { message?: unknown } | null)?.message ?? '').includes(code);
