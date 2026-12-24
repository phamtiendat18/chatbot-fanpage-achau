const fs = require('fs');
const path = require('path');
require('dotenv').config();

const DATA_DIR = path.join(__dirname, '..', 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

const DEFAULT_SETTINGS = {
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3-flash-preview',
  fbVerifyToken: process.env.FB_VERIFY_TOKEN || 'achau_verify_token_2026',
  fbPageAccessToken: process.env.FB_PAGE_ACCESS_TOKEN || '',
  fbPageId: process.env.FB_PAGE_ID || '',
  fbAppId: process.env.FB_APP_ID || '1860501078605351',
  fbAppSecret: process.env.FB_APP_SECRET || '',
  googleSheetsWebhookUrl: process.env.GOOGLE_SHEETS_WEBHOOK_URL || '',
  sheetTitle: process.env.SHEET_TITLE || 'BẢNG THEO DÕI KHÁCH HÀNG FANPAGE Á CHÂU',
  hotline: process.env.HOTLINE || '0965 379 791',
  port: Number(process.env.PORT) || 3456
};

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getSettings() {
  ensureDataDir();
  let saved = {};
  if (fs.existsSync(SETTINGS_FILE)) {
    try {
      saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    } catch (err) {
      console.error('Lỗi đọc settings.json:', err.message);
    }
  }
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    geminiApiKey: saved.geminiApiKey || process.env.GEMINI_API_KEY || '',
    fbPageAccessToken: saved.fbPageAccessToken || process.env.FB_PAGE_ACCESS_TOKEN || '',
    fbVerifyToken: saved.fbVerifyToken || process.env.FB_VERIFY_TOKEN || DEFAULT_SETTINGS.fbVerifyToken,
    fbPageId: saved.fbPageId || process.env.FB_PAGE_ID || '',
    fbAppSecret: saved.fbAppSecret || process.env.FB_APP_SECRET || '',
    googleSheetsWebhookUrl: saved.googleSheetsWebhookUrl || process.env.GOOGLE_SHEETS_WEBHOOK_URL || ''
  };
}

function updateSettings(partial) {
  ensureDataDir();
  const current = getSettings();
  const allowedKeys = [
    'geminiApiKey',
    'geminiModel',
    'fbVerifyToken',
    'fbPageAccessToken',
    'fbPageId',
    'fbAppId',
    'fbAppSecret',
    'googleSheetsWebhookUrl',
    'sheetTitle',
    'hotline'
  ];

  const updated = { ...current };
  for (const key of allowedKeys) {
    if (partial[key] !== undefined) {
      updated[key] = typeof partial[key] === 'string' ? partial[key].trim() : partial[key];
    }
  }

  const tmpFile = `${SETTINGS_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(updated, null, 2), 'utf8');
  fs.renameSync(tmpFile, SETTINGS_FILE);
  return updated;
}

function maskSecret(str) {
  if (!str) return '';
  if (str.length <= 8) return '********';
  return `${str.slice(0, 4)}...${str.slice(-4)}`;
}

module.exports = {
  DATA_DIR,
  getSettings,
  updateSettings,
  maskSecret
};
