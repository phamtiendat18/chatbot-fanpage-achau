const { getSettings } = require('./config');

/**
 * Đồng bộ tự động dòng khách hàng lên Google Sheets (chia mỗi tháng 1 tab "Tháng MM/YYYY")
 * thông qua Google Apps Script Web App URL gắn trên file Google Sheet của khách.
 */
async function syncLeadToGoogleSheets(lead, action = 'upsert') {
  const settings = getSettings();
  const webhookUrl = settings.googleSheetsWebhookUrl;
  if (!webhookUrl || webhookUrl.includes('docs.google.com/spreadsheets')) {
    return { synced: false, reason: 'NO_WEBHOOK_URL' };
  }

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      body: JSON.stringify({
        action,
        sheetTitle: settings.sheetTitle || 'BẢNG THEO DÕI KHÁCH HÀNG FANPAGE Á CHÂU',
        lead
      })
    });

    const text = await response.text();
    let data = {};
    try {
      data = JSON.parse(text);
    } catch (_) {
      data = { raw: text.slice(0, 200) };
    }

    if (!response.ok) {
      console.error('Lỗi đồng bộ Google Sheets:', response.status, text.slice(0, 200));
      return { synced: false, status: response.status, data };
    }
    return { synced: true, data };
  } catch (err) {
    console.error('Không thể kết nối Google Sheets Webhook:', err.message);
    return { synced: false, error: err.message };
  }
}

module.exports = {
  syncLeadToGoogleSheets
};
