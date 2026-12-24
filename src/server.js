const fs = require('fs');
const path = require('path');
const express = require('express');
const { getSettings, updateSettings, maskSecret } = require('./config');
const {
  getAllLeadsGrouped,
  createManualLead,
  updateLead,
  deleteLead,
  listConversations,
  getConversation,
  resetConversation
} = require('./store');
const { handleCustomerTurn } = require('./chatController');
const { generateWorkbookBuffer } = require('./excelExporter');
const { syncLeadToGoogleSheets } = require('./googleSheetsSync');
const facebookWebhookRouter = require('./facebookWebhook');
const partnerWebhookRouter = require('./partnerWebhook');
const { startFacebookPoller } = require('./facebookPoller');
const { resolvePageAccessToken, inspectFacebookToken } = require('./facebookApi');

const app = express();

// Bảo vệ trang quản lý bằng mật khẩu khi đưa lên Server Online (nếu đặt biến môi trường ADMIN_PASSWORD)
function adminAuthMiddleware(req, res, next) {
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  if (!adminPassword) return next();

  // Luôn mở công khai các cổng nhận tin nhắn Webhook & kiểm tra sức khỏe server
  if (
    req.path.startsWith('/webhook') ||
    req.path.startsWith('/api/partner-webhook') ||
    req.path === '/health' ||
    req.path === '/privacy'
  ) {
    return next();
  }

  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Basic ')) {
    const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
    const sepIdx = decoded.indexOf(':');
    const pass = sepIdx !== -1 ? decoded.slice(sepIdx + 1) : '';
    if (pass === adminPassword) {
      return next();
    }
  }

  res.setHeader('WWW-Authenticate', 'Basic realm="Quan Ly Chatbot Fanpage A Chau"');
  return res.status(401).send('Vui long nhap mat khau quan tri (Ten dang nhap: admin).');
}

// Lưu rawBody để xác thực chữ ký Facebook Webhook (X-Hub-Signature-256)
app.use(
  express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    }
  })
);
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

app.use(adminAuthMiddleware);
app.use(express.static(path.join(__dirname, '..', 'public')));

// Cổng kiểm tra sức khỏe máy chủ 24/7 (dùng cho Render / Railway / UptimeRobot)
app.get('/health', (_req, res) => {
  res.status(200).json({ ok: true, status: 'alive', time: new Date().toISOString() });
});

// Tuyến Webhook kết nối trực tiếp Facebook Fanpage
app.use('/webhook', facebookWebhookRouter);

// Tuyến Webhook đa năng kết nối Fchat.vn / Botcake.io (Pancake) / ManyChat
app.use('/api/partner-webhook', partnerWebhookRouter);

// Trang Chính sách quyền riêng tư chuẩn để bật Chế độ Chính thức (Live Mode) trên Meta App
app.get('/privacy', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(`<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><title>Chính sách quyền riêng tư - Phụ Tùng Máy Á Châu</title></head>
<body style="font-family:sans-serif;max-width:760px;margin:40px auto;line-height:1.6;padding:0 16px;">
  <h1>Chính sách quyền riêng tư (Privacy Policy)</h1>
  <p>Ứng dụng hỗ trợ tiếp nhận tin nhắn và bình luận khách hàng trên Fanpage Phụ Tùng Máy Á Châu.</p>
  <ul>
    <li><strong>Dữ liệu thu thập:</strong> Tên hiển thị Facebook, nội dung tin nhắn/bình luận hỏi mua phụ tùng, số điện thoại và địa chỉ giao hàng do khách hàng tự nguyện cung cấp.</li>
    <li><strong>Mục đích sử dụng:</strong> Chỉ sử dụng để bộ phận kinh doanh liên hệ tư vấn, báo giá và giao phụ tùng máy theo yêu cầu của khách hàng. Không chia sẻ cho bên thứ ba.</li>
    <li><strong>Yêu cầu xóa dữ liệu:</strong> Khách hàng có thể nhắn tin trực tiếp lên Fanpage hoặc gọi 0965 379 791 để yêu cầu xóa toàn bộ thông tin liên hệ bất cứ lúc nào.</li>
  </ul>
</body></html>`);
});

// API: Kiểm tra trạng thái cấu hình
app.get('/api/settings', async (_req, res) => {
  const s = getSettings();
  const appsScriptPath = path.join(__dirname, '..', 'scripts', 'google-apps-script.gs');
  const appsScriptCode = fs.existsSync(appsScriptPath)
    ? fs.readFileSync(appsScriptPath, 'utf8')
    : '';
  const fbTokenStatus = await inspectFacebookToken(s.fbPageAccessToken);

  res.json({
    hasGeminiKey: Boolean(s.geminiApiKey),
    geminiKeyMasked: maskSecret(s.geminiApiKey),
    geminiModel: s.geminiModel,
    fbVerifyToken: s.fbVerifyToken,
    hasFbPageToken: Boolean(s.fbPageAccessToken),
    fbPageTokenMasked: maskSecret(s.fbPageAccessToken),
    fbTokenStatus,
    fbPageId: s.fbPageId,
    fbAppId: s.fbAppId || '1860501078605351',
    hasFbAppSecret: Boolean(s.fbAppSecret),
    fbAppSecretMasked: maskSecret(s.fbAppSecret),
    googleSheetsWebhookUrl: s.googleSheetsWebhookUrl,
    sheetTitle: s.sheetTitle,
    hotline: s.hotline,
    appsScriptCode
  });
});

// API: Lưu cấu hình từ giao diện quản lý
app.post('/api/settings', async (req, res) => {
  const body = req.body || {};
  const patch = {};

  // Chỉ ghi đè khóa bí mật nếu người dùng thực sự nhập giá trị mới (không phải chuỗi rỗng khi giữ nguyên)
  if (body.geminiApiKey !== undefined && body.geminiApiKey !== '__KEEP__') {
    patch.geminiApiKey = body.geminiApiKey;
  }
  const currentSettings = getSettings();
  if (body.fbAppSecret !== undefined && body.fbAppSecret !== '__KEEP__') {
    patch.fbAppSecret = body.fbAppSecret;
  }
  const effectiveAppId = (body.fbAppId !== undefined ? body.fbAppId : currentSettings.fbAppId || '1860501078605351').trim();
  const effectiveAppSecret = (
    patch.fbAppSecret !== undefined ? patch.fbAppSecret : currentSettings.fbAppSecret || ''
  ).trim();

  if (body.fbPageAccessToken !== undefined && body.fbPageAccessToken !== '__KEEP__') {
    const resolved = await resolvePageAccessToken(
      body.fbPageAccessToken.trim(),
      (body.fbPageId || currentSettings.fbPageId || '').trim(),
      effectiveAppId,
      effectiveAppSecret
    );
    patch.fbPageAccessToken = resolved.token;
    if (resolved.pageId && !body.fbPageId) {
      patch.fbPageId = resolved.pageId;
    }
  }

  for (const field of [
    'geminiModel',
    'fbVerifyToken',
    'fbPageId',
    'fbAppId',
    'googleSheetsWebhookUrl',
    'sheetTitle',
    'hotline'
  ]) {
    if (body[field] !== undefined) {
      patch[field] = body[field];
    }
  }

  const updated = updateSettings(patch);

  // Tự động đẩy dữ liệu hiện có lên Google Sheets ngay khi người dùng dán đúng link Apps Script (/exec)
  if (
    updated.googleSheetsWebhookUrl &&
    updated.googleSheetsWebhookUrl.includes('script.google.com')
  ) {
    const grouped = getAllLeadsGrouped();
    for (const sheet of grouped.sheets) {
      for (const lead of grouped.bySheet[sheet] || []) {
        syncLeadToGoogleSheets(lead, 'upsert').catch(() => {});
      }
    }
  }

  res.json({
    ok: true,
    hasGeminiKey: Boolean(updated.geminiApiKey),
    geminiModel: updated.geminiModel
  });
});

// API: Lấy danh sách khách hàng chia theo từng sheet tháng (Tháng MM/YYYY)
app.get('/api/leads', (_req, res) => {
  const settings = getSettings();
  const grouped = getAllLeadsGrouped();
  res.json({
    sheetTitle: settings.sheetTitle,
    ...grouped
  });
});

// API: Thêm dòng khách hàng thủ công trên bảng quản lý
app.post('/api/leads', async (req, res) => {
  const lead = createManualLead(req.body || {});
  const syncResult = await syncLeadToGoogleSheets(lead, 'upsert');
  res.json({ ok: true, lead, syncResult });
});

// API: Cập nhật trực tiếp ô trên bảng quản lý (TV viên, Báo cáo tư vấn, Tình trạng, SĐT...)
app.patch('/api/leads/:id', async (req, res) => {
  const updated = updateLead(req.params.id, req.body || {});
  if (!updated) {
    return res.status(404).json({ ok: false, error: 'Không tìm thấy khách hàng.' });
  }
  const syncResult = await syncLeadToGoogleSheets(updated, 'upsert');
  res.json({ ok: true, lead: updated, syncResult });
});

// API: Xóa dòng khách hàng
app.delete('/api/leads/:id', async (req, res) => {
  const grouped = getAllLeadsGrouped();
  let targetLead = null;
  for (const s of grouped.sheets) {
    const found = (grouped.bySheet[s] || []).find((l) => l.id === req.params.id);
    if (found) {
      targetLead = found;
      break;
    }
  }
  const ok = deleteLead(req.params.id);
  if (!ok) {
    return res.status(404).json({ ok: false, error: 'Không tìm thấy khách hàng.' });
  }
  if (targetLead) {
    await syncLeadToGoogleSheets(targetLead, 'delete');
  }
  res.json({ ok: true });
});

// API: Đồng bộ toàn bộ dữ liệu hiện tại lên Google Sheets
app.post('/api/leads/sync-google-sheets', async (_req, res) => {
  const settings = getSettings();
  if (!settings.googleSheetsWebhookUrl) {
    return res.status(400).json({
      ok: false,
      error: 'Chưa nhập Google Sheets Webhook URL trong mục Cài đặt.'
    });
  }
  const grouped = getAllLeadsGrouped();
  let syncedCount = 0;
  for (const sheet of grouped.sheets) {
    for (const lead of grouped.bySheet[sheet] || []) {
      const r = await syncLeadToGoogleSheets(lead, 'upsert');
      if (r.synced) syncedCount++;
    }
  }
  res.json({ ok: true, syncedCount });
});

// API: Xuất file Excel (.xlsx) chuẩn mẫu "BẢNG THEO DÕI KHÁCH HÀNG FANPAGE Á CHÂU" chia mỗi tháng 1 sheet
app.get('/api/leads/export.xlsx', async (req, res) => {
  try {
    const onlyMonth = req.query.month || null;
    const buffer = await generateWorkbookBuffer(onlyMonth);
    const fileName = 'Bang_Theo_Doi_Khach_Hang_Fanpage_A_Chau.xlsx';
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('Lỗi xuất Excel:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// API: Lịch sử hội thoại
app.get('/api/conversations', (_req, res) => {
  res.json({ conversations: listConversations() });
});

app.get('/api/conversations/:id', (req, res) => {
  const conv = getConversation(req.params.id);
  if (!conv) return res.status(404).json({ ok: false, error: 'Không tìm thấy hội thoại.' });
  res.json({ conversation: conv });
});

// API: Khung giả lập Test Fanpage trực tiếp trên máy (cả Inbox lẫn Bình luận bài viết)
app.post('/api/simulate', async (req, res) => {
  try {
    const {
      sessionId = 'sim_default',
      customerName = 'Anh Hùng',
      text = '',
      source = 'inbox',
      postContext = ''
    } = req.body || {};

    if (!String(text).trim()) {
      return res.status(400).json({ ok: false, error: 'Vui lòng nhập nội dung tin nhắn hoặc bình luận.' });
    }

    const convKey = sessionId.startsWith('sim_') ? sessionId : `sim_${sessionId}`;
    const out = await handleCustomerTurn({
      conversationKey: convKey,
      senderId: convKey,
      senderName: customerName || 'Khách test',
      text: String(text).trim(),
      source: source === 'comment' ? 'comment' : 'inbox',
      channel: 'simulator',
      postContext
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    console.error('Lỗi giả lập chat:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// API: Tạo phiên khách hàng mới để test lại từ đầu
app.post('/api/simulate/reset', (req, res) => {
  const { sessionId = 'sim_default', customerName = 'Anh Hùng' } = req.body || {};
  const convKey = sessionId.startsWith('sim_') ? sessionId : `sim_${sessionId}`;
  const conv = resetConversation(convKey, {
    senderId: convKey,
    senderName: customerName,
    channel: 'simulator'
  });
  res.json({ ok: true, conversation: conv });
});

const settings = getSettings();
const PORT = settings.port || 3456;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log('=====================================================');
    console.log(`CHATBOT FANPAGE PHỤ TÙNG MÁY ĐANG CHẠY TẠI:`);
    console.log(`-> Trang Quản Lý & Test Chatbot: http://localhost:${PORT}`);
    console.log(`-> Địa chỉ Webhook Facebook:     http://localhost:${PORT}/webhook`);
    console.log('=====================================================');
    startFacebookPoller();
  });
}

module.exports = app;
