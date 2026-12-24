const state = {
  sheets: [],
  bySheet: {},
  activeSheet: '',
  customSheets: [],
  searchQuery: '',
  simSessionId: 'sim_' + Date.now(),
  simMode: 'inbox', // 'inbox' | 'comment'
  settings: null
};

const els = {
  aiStatusBadge: document.getElementById('aiStatusBadge'),
  aiStatusText: document.getElementById('aiStatusText'),
  sheetBannerTitle: document.getElementById('sheetBannerTitle'),
  leadsTableBody: document.getElementById('leadsTableBody'),
  monthTabsList: document.getElementById('monthTabsList'),
  searchInput: document.getElementById('searchInput'),
  btnAddRow: document.getElementById('btnAddRow'),
  btnAddMonthTab: document.getElementById('btnAddMonthTab'),
  btnSyncSheets: document.getElementById('btnSyncSheets'),

  // Simulator
  simCustomerName: document.getElementById('simCustomerName'),
  btnNewCustomer: document.getElementById('btnNewCustomer'),
  commentPostBox: document.getElementById('commentPostBox'),
  simPostContext: document.getElementById('simPostContext'),
  chatMessages: document.getElementById('chatMessages'),
  chatForm: document.getElementById('chatForm'),
  chatInput: document.getElementById('chatInput'),
  btnSendChat: document.getElementById('btnSendChat'),
  stDemand: document.getElementById('stDemand'),
  stCompany: document.getElementById('stCompany'),
  stAddress: document.getElementById('stAddress'),
  stPhone: document.getElementById('stPhone'),

  // Settings Modal
  settingsModal: document.getElementById('settingsModal'),
  btnOpenSettings: document.getElementById('btnOpenSettings'),
  btnCloseSettings: document.getElementById('btnCloseSettings'),
  btnSaveSettings: document.getElementById('btnSaveSettings'),
  settingsSaveMsg: document.getElementById('settingsSaveMsg'),
  cfgGeminiKey: document.getElementById('cfgGeminiKey'),
  cfgGeminiKeyHint: document.getElementById('cfgGeminiKeyHint'),
  cfgGeminiModel: document.getElementById('cfgGeminiModel'),
  cfgHotline: document.getElementById('cfgHotline'),
  cfgSheetTitle: document.getElementById('cfgSheetTitle'),
  cfgGoogleSheetsUrl: document.getElementById('cfgGoogleSheetsUrl'),
  appsScriptViewer: document.getElementById('appsScriptViewer'),
  btnCopyAppsScript: document.getElementById('btnCopyAppsScript'),
  cfgFbVerifyToken: document.getElementById('cfgFbVerifyToken'),
  cfgFbPageId: document.getElementById('cfgFbPageId'),
  cfgFbAppId: document.getElementById('cfgFbAppId'),
  cfgFbPageToken: document.getElementById('cfgFbPageToken'),
  cfgFbTokenHint: document.getElementById('cfgFbTokenHint'),
  cfgFbAppSecret: document.getElementById('cfgFbAppSecret'),
  cfgFbSecretHint: document.getElementById('cfgFbSecretHint'),

  // History Modal
  historyModal: document.getElementById('historyModal'),
  btnOpenHistory: document.getElementById('btnOpenHistory'),
  btnCloseHistory: document.getElementById('btnCloseHistory'),
  historyList: document.getElementById('historyList'),
  historyDetail: document.getElementById('historyDetail')
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function loadSettings() {
  const res = await fetch('/api/settings');
  const data = await res.json();
  state.settings = data;

  els.sheetBannerTitle.textContent = data.sheetTitle || 'BẢNG THEO DÕI KHÁCH HÀNG FANPAGE Á CHÂU';
  if (data.hasGeminiKey) {
    els.aiStatusBadge.className = 'status-pill ok';
    els.aiStatusText.textContent = `Gemini AI đã bật (${data.geminiModel})`;
    els.cfgGeminiKeyHint.textContent = `Đã lưu khóa: ${data.geminiKeyMasked} (Để trống nếu giữ nguyên)`;
  } else {
    els.aiStatusBadge.className = 'status-pill warn';
    els.aiStatusText.textContent = 'Chế độ thử nhanh (Bấm để nhập Gemini API Key)';
    els.cfgGeminiKeyHint.textContent = 'Chưa có Gemini API Key — hệ thống đang dùng bộ quy tắc mô phỏng nội bộ.';
  }

  els.cfgGeminiModel.value = data.geminiModel || 'gemini-2.5-flash';
  els.cfgHotline.value = data.hotline || '0965 379 791';
  els.cfgSheetTitle.value = data.sheetTitle || 'BẢNG THEO DÕI KHÁCH HÀNG FANPAGE Á CHÂU';
  els.cfgGoogleSheetsUrl.value = data.googleSheetsWebhookUrl || '';
  els.appsScriptViewer.value = data.appsScriptCode || '';
  els.cfgFbVerifyToken.value = data.fbVerifyToken || 'achau_verify_token_2026';
  els.cfgFbPageId.value = data.fbPageId || '';
  if (els.cfgFbAppId) els.cfgFbAppId.value = data.fbAppId || '1860501078605351';

  const fbStatus = data.fbTokenStatus || {};
  if (fbStatus.status === 'EXPIRED') {
    els.aiStatusBadge.className = 'status-pill warn';
    els.aiStatusText.textContent = 'Facebook Token hết hạn (Bấm để tạo mã Vĩnh viễn)';
  }
  els.cfgFbTokenHint.style.color = fbStatus.status === 'EXPIRED' ? '#c5221f' : '#188038';
  els.cfgFbTokenHint.textContent = data.hasFbPageToken
    ? `${fbStatus.label || 'Đã lưu Page Token'} (${data.fbPageTokenMasked})`
    : 'Chưa có Facebook Page Token';
  els.cfgFbSecretHint.textContent = data.hasFbAppSecret
    ? `Đã lưu App Secret: ${data.fbAppSecretMasked} (Để trống nếu giữ nguyên)`
    : 'Điền Khóa bí mật ứng dụng một lần để hệ thống tự đổi Token 1 giờ thành Vĩnh viễn!';
}

async function loadLeads() {
  const res = await fetch('/api/leads');
  const data = await res.json();

  const mergedSheets = Array.from(new Set([...(data.sheets || []), ...state.customSheets]));
  state.sheets = mergedSheets;
  state.bySheet = data.bySheet || {};
  for (const cs of state.customSheets) {
    if (!state.bySheet[cs]) state.bySheet[cs] = [];
  }

  if (!state.activeSheet || !state.sheets.includes(state.activeSheet)) {
    state.activeSheet = data.currentMonth || state.sheets[state.sheets.length - 1] || '';
  }

  renderMonthTabs();
  renderLeadsTable();
}

function renderMonthTabs() {
  els.monthTabsList.innerHTML = '';
  for (const sheetName of state.sheets) {
    const count = (state.bySheet[sheetName] || []).length;
    const btn = document.createElement('button');
    btn.className = 'month-tab' + (sheetName === state.activeSheet ? ' active' : '');
    btn.textContent = `${sheetName} (${count})`;
    btn.addEventListener('click', () => {
      state.activeSheet = sheetName;
      renderMonthTabs();
      renderLeadsTable();
    });
    els.monthTabsList.appendChild(btn);
  }
}

function renderLeadsTable() {
  const rows = state.bySheet[state.activeSheet] || [];
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = q
    ? rows.filter((r) =>
        [
          r.contactDate,
          r.customerName,
          r.companyName,
          r.address,
          r.phone,
          r.businessField,
          r.demand,
          r.consultant,
          r.consultReport,
          r.status
        ]
          .join(' ')
          .toLowerCase()
          .includes(q)
      )
    : rows;

  if (filtered.length === 0) {
    els.leadsTableBody.innerHTML = `<tr><td colspan="12" class="empty-row">Chưa có khách hàng nào trong <strong>${escapeHtml(
      state.activeSheet
    )}</strong>. Hãy chat thử ở khung bên phải hoặc bấm "+ Thêm dòng thủ công".</td></tr>`;
    return;
  }

  els.leadsTableBody.innerHTML = filtered
    .map(
      (lead, idx) => `
      <tr data-id="${escapeHtml(lead.id)}">
        <td class="cell-center">${lead.stt || idx + 1}</td>
        <td class="cell-center" contenteditable="true" data-field="contactDate">${escapeHtml(lead.contactDate)}</td>
        <td contenteditable="true" data-field="customerName">${escapeHtml(lead.customerName)}</td>
        <td contenteditable="true" data-field="companyName">${escapeHtml(lead.companyName)}</td>
        <td contenteditable="true" data-field="address">${escapeHtml(lead.address)}</td>
        <td contenteditable="true" data-field="phone" class="${lead.phone ? 'phone-ready' : ''}">${escapeHtml(lead.phone)}</td>
        <td contenteditable="true" data-field="businessField">${escapeHtml(lead.businessField)}</td>
        <td contenteditable="true" data-field="demand">${escapeHtml(lead.demand)}</td>
        <td contenteditable="true" data-field="consultant">${escapeHtml(lead.consultant)}</td>
        <td contenteditable="true" data-field="consultReport">${escapeHtml(lead.consultReport)}</td>
        <td contenteditable="true" data-field="status">${escapeHtml(lead.status)}</td>
        <td class="cell-center">
          <button class="del-row-btn" data-del="${escapeHtml(lead.id)}" title="Xóa dòng này">&times;</button>
        </td>
      </tr>
    `
    )
    .join('');

  // Tự động lưu khi sửa ô trên bảng
  els.leadsTableBody.querySelectorAll('td[contenteditable="true"]').forEach((cell) => {
    const initialVal = cell.textContent;
    cell.addEventListener('blur', async () => {
      const newVal = cell.textContent.trim();
      if (newVal === initialVal) return;
      const tr = cell.closest('tr');
      const id = tr.dataset.id;
      const field = cell.dataset.field;
      await fetch(`/api/leads/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: newVal })
      });
      await loadLeads();
    });
  });

  // Nút xóa dòng
  els.leadsTableBody.querySelectorAll('button[data-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.del;
      if (!confirm('Xóa dòng khách hàng này khỏi bảng?')) return;
      await fetch(`/api/leads/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadLeads();
    });
  });
}

function updateExtractedCard(convState) {
  if (!convState) {
    els.stDemand.textContent = 'Chưa có';
    els.stCompany.textContent = 'Chưa có';
    els.stAddress.textContent = 'Chưa có';
    els.stPhone.textContent = 'Chưa có';
    return;
  }
  const part = convState.part || '';
  const model = convState.machineBrandModel && convState.machineBrandModel !== 'SKIPPED' ? convState.machineBrandModel : '';
  els.stDemand.textContent = [part, model].filter(Boolean).join(' - ') || 'Chưa có';

  if (convState.buyerType === 'COMPANY') {
    els.stCompany.textContent = convState.companyName && convState.companyName !== 'SKIPPED'
      ? convState.companyName
      : 'Công ty (chưa rõ tên)';
  } else if (convState.buyerType === 'INDIVIDUAL') {
    els.stCompany.textContent = 'Cá nhân';
  } else if (convState.buyerType === 'SKIPPED') {
    els.stCompany.textContent = 'Khách bỏ qua';
  } else {
    els.stCompany.textContent = 'Chưa có';
  }

  els.stAddress.textContent =
    convState.address === 'SKIPPED' ? 'Khách bỏ qua' : convState.address || 'Chưa có';
  els.stPhone.textContent = convState.phone || 'Chưa có';
}

function appendChatBubble({ role, text, tag = '', extraClass = '' }) {
  const welcome = els.chatMessages.querySelector('.chat-welcome');
  if (welcome) welcome.remove();

  const div = document.createElement('div');
  div.className = `msg-bubble ${role === 'user' ? 'msg-user' : 'msg-bot'} ${extraClass}`;
  if (tag) {
    const span = document.createElement('span');
    span.className = 'msg-tag';
    span.textContent = tag;
    div.appendChild(span);
  }
  const p = document.createElement('div');
  p.textContent = text;
  div.appendChild(p);
  els.chatMessages.appendChild(div);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

async function sendSimulatedMessage(text, overrideMode = null) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return;

  const source = overrideMode || state.simMode;
  const customerName = els.simCustomerName.value.trim() || 'Anh Hùng';
  const postContext = source === 'comment' ? els.simPostContext.value.trim() : '';

  appendChatBubble({
    role: 'user',
    text: cleanText,
    tag: source === 'comment' ? `${customerName} (Bình luận dưới bài viết)` : `${customerName} (Nhắn Inbox)`,
    extraClass: source === 'comment' ? 'is-comment' : ''
  });

  els.chatInput.value = '';
  els.btnSendChat.disabled = true;
  els.btnSendChat.textContent = '...';

  try {
    const res = await fetch('/api/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: state.simSessionId,
        customerName,
        text: cleanText,
        source,
        postContext
      })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      appendChatBubble({
        role: 'bot',
        text: `Lỗi: ${data.error || 'Không thể xử lý tin nhắn'}`,
        tag: 'Hệ thống'
      });
      return;
    }

    if (source === 'comment') {
      appendChatBubble({
        role: 'bot',
        text: data.publicReply,
        tag: 'Fanpage trả lời công khai dưới bình luận',
        extraClass: 'is-public-comment'
      });

      if (data.isPurchaseRelatedComment && data.privateReplyForComment) {
        appendChatBubble({
          role: 'bot',
          text: data.privateReplyForComment,
          tag: 'Fanpage tự động nhắn riêng vào Inbox cho khách',
          extraClass: 'is-private-reply'
        });
        // Tự chuyển sang tab Inbox để khách chat tiếp mượt mà như trải nghiệm thật trên Facebook
        setSimMode('inbox');
      }
    } else {
      const bubbles = Array.isArray(data.replyMessages) && data.replyMessages.length > 0
        ? data.replyMessages
        : [data.replyToCustomer];
      const tagLabel =
        data.mode === 'gemini'
          ? `Nhân viên Fanpage (${data.model})`
          : 'Nhân viên Fanpage (Trực page)';

      for (let i = 0; i < bubbles.length; i++) {
        if (i > 0) {
          await new Promise((r) => setTimeout(r, 550));
        }
        appendChatBubble({
          role: 'bot',
          text: bubbles[i],
          tag: tagLabel
        });
      }
    }

    updateExtractedCard(data.conversation?.state);
    await loadLeads();
  } catch (err) {
    appendChatBubble({
      role: 'bot',
      text: `Lỗi kết nối: ${err.message}`,
      tag: 'Hệ thống'
    });
  } finally {
    els.btnSendChat.disabled = false;
    els.btnSendChat.textContent = 'Gửi';
    els.chatInput.focus();
  }
}

function setSimMode(mode) {
  state.simMode = mode;
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
  els.commentPostBox.classList.toggle('hidden', mode !== 'comment');
  els.chatInput.placeholder =
    mode === 'comment'
      ? 'Nhập bình luận của khách dưới bài đăng Fanpage...'
      : 'Nhập tin nhắn Inbox của khách hàng...';
}

// EVENTS
document.querySelectorAll('.mode-tab').forEach((btn) => {
  btn.addEventListener('click', () => setSimMode(btn.dataset.mode));
});

document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const mode = chip.dataset.mode || 'inbox';
    setSimMode(mode);
    sendSimulatedMessage(chip.dataset.text, mode);
  });
});

els.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  sendSimulatedMessage(els.chatInput.value);
});

els.btnNewCustomer.addEventListener('click', () => {
  state.simSessionId = 'sim_' + Date.now();
  const randomNames = ['Anh Tuấn', 'Duy Khương', 'Anh Minh', 'Anh Phương', 'Anh Trung'];
  const nextName = randomNames[Math.floor(Math.random() * randomNames.length)];
  els.simCustomerName.value = nextName;
  els.chatMessages.innerHTML = `<div class="chat-welcome">Đã tạo phiên khách hàng mới (<strong>${escapeHtml(
    nextName
  )}</strong>). Bắt đầu nhắn thử để tạo dòng mới trên bảng theo dõi!</div>`;
  updateExtractedCard(null);
});

els.searchInput.addEventListener('input', () => {
  state.searchQuery = els.searchInput.value;
  renderLeadsTable();
});

els.btnAddRow.addEventListener('click', async () => {
  await fetch('/api/leads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ monthSheet: state.activeSheet })
  });
  await loadLeads();
});

els.btnAddMonthTab.addEventListener('click', () => {
  const input = prompt('Nhập tên sheet tháng muốn thêm (VD: Tháng 01/2027):', 'Tháng 01/2027');
  if (!input || !input.trim()) return;
  const name = input.trim();
  if (!state.customSheets.includes(name)) {
    state.customSheets.push(name);
  }
  state.activeSheet = name;
  loadLeads();
});

els.btnSyncSheets.addEventListener('click', async () => {
  els.btnSyncSheets.disabled = true;
  els.btnSyncSheets.textContent = 'Đang đồng bộ...';
  try {
    const res = await fetch('/api/leads/sync-google-sheets', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      alert(data.error || 'Chưa cấu hình Google Sheets URL.');
      els.settingsModal.classList.remove('hidden');
      switchSettingsTab('tab-gsheets');
    } else {
      alert(`Đã đồng bộ thành công ${data.syncedCount} dòng khách hàng lên Google Sheets!`);
    }
  } finally {
    els.btnSyncSheets.disabled = false;
    els.btnSyncSheets.textContent = 'Đồng bộ Google Sheets';
  }
});

// SETTINGS MODAL
function switchSettingsTab(tabId) {
  document.querySelectorAll('.s-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabId);
  });
  document.querySelectorAll('.s-pane').forEach((p) => {
    p.classList.toggle('hidden', p.id !== tabId);
  });
}

document.querySelectorAll('.s-tab').forEach((b) => {
  b.addEventListener('click', () => switchSettingsTab(b.dataset.tab));
});

function openSettings() {
  els.settingsSaveMsg.textContent = '';
  els.cfgGeminiKey.value = '';
  els.cfgFbPageToken.value = '';
  els.cfgFbAppSecret.value = '';
  els.settingsModal.classList.remove('hidden');
}

els.btnOpenSettings.addEventListener('click', openSettings);
els.aiStatusBadge.addEventListener('click', openSettings);
els.btnCloseSettings.addEventListener('click', () => els.settingsModal.classList.add('hidden'));

els.btnCopyAppsScript.addEventListener('click', async () => {
  await navigator.clipboard.writeText(els.appsScriptViewer.value);
  els.btnCopyAppsScript.textContent = 'Đã sao chép!';
  setTimeout(() => {
    els.btnCopyAppsScript.textContent = 'Sao chép mã Apps Script';
  }, 2000);
});

els.btnSaveSettings.addEventListener('click', async () => {
  const payload = {
    geminiApiKey: els.cfgGeminiKey.value.trim() ? els.cfgGeminiKey.value.trim() : '__KEEP__',
    geminiModel: els.cfgGeminiModel.value,
    hotline: els.cfgHotline.value.trim(),
    sheetTitle: els.cfgSheetTitle.value.trim(),
    googleSheetsWebhookUrl: els.cfgGoogleSheetsUrl.value.trim(),
    fbVerifyToken: els.cfgFbVerifyToken.value.trim(),
    fbPageId: els.cfgFbPageId.value.trim(),
    fbAppId: els.cfgFbAppId ? els.cfgFbAppId.value.trim() : '1860501078605351',
    fbPageAccessToken: els.cfgFbPageToken.value.trim() ? els.cfgFbPageToken.value.trim() : '__KEEP__',
    fbAppSecret: els.cfgFbAppSecret.value.trim() ? els.cfgFbAppSecret.value.trim() : '__KEEP__'
  };

  const res = await fetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (res.ok) {
    els.settingsSaveMsg.textContent = 'Đã lưu cài đặt thành công!';
    await loadSettings();
    setTimeout(() => {
      els.settingsModal.classList.add('hidden');
    }, 700);
  }
});

// HISTORY MODAL
els.btnOpenHistory.addEventListener('click', async () => {
  els.historyModal.classList.remove('hidden');
  const res = await fetch('/api/conversations');
  const data = await res.json();
  const list = data.conversations || [];
  if (list.length === 0) {
    els.historyList.innerHTML = '<div class="history-item"><small>Chưa có hội thoại nào.</small></div>';
    return;
  }

  els.historyList.innerHTML = list
    .map(
      (c) => `
      <div class="history-item" data-cid="${escapeHtml(c.id)}">
        <strong>${escapeHtml(c.senderName || c.id)}</strong>
        <small>${c.channel === 'facebook' ? 'Facebook Fanpage' : 'Test giả lập'} &bull; ${
        (c.messages || []).length
      } tin</small>
      </div>
    `
    )
    .join('');

  els.historyList.querySelectorAll('.history-item[data-cid]').forEach((item) => {
    item.addEventListener('click', () => {
      els.historyList.querySelectorAll('.history-item').forEach((i) => i.classList.remove('active'));
      item.classList.add('active');
      const conv = list.find((c) => c.id === item.dataset.cid);
      if (!conv) return;
      els.historyDetail.innerHTML = (conv.messages || [])
        .map((m) => {
          const isUser = m.role === 'user';
          const label =
            m.type === 'comment'
              ? 'Khách bình luận bài viết'
              : m.type === 'comment_reply'
              ? 'Bot trả lời bình luận công khai'
              : m.type === 'private_reply'
              ? 'Bot nhắn riêng vào Inbox'
              : isUser
              ? 'Khách nhắn Inbox'
              : 'Bot trả lời Inbox';
          return `<div class="msg-bubble ${isUser ? 'msg-user' : 'msg-bot'}">
            <span class="msg-tag">${escapeHtml(label)}</span>
            <div>${escapeHtml(m.text)}</div>
          </div>`;
        })
        .join('');
    });
  });
});

els.btnCloseHistory.addEventListener('click', () => els.historyModal.classList.add('hidden'));

// INIT
(async function init() {
  await loadSettings();
  await loadLeads();
  // Tự động cập nhật bảng mỗi 4 giây khi có khách nhắn trên Facebook Fanpage (không làm gián đoạn khi đang gõ sửa ô)
  setInterval(() => {
    if (!document.activeElement || !document.activeElement.isContentEditable) {
      loadLeads().catch(() => {});
    }
  }, 4000);
})();

