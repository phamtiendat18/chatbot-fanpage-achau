const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR } = require('./config');

const DB_FILE = path.join(DATA_DIR, 'db.json');

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const initial = {
      leads: [],
      conversations: {},
      processedEvents: []
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf8');
  }
}

function readDb() {
  ensureDb();
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      leads: Array.isArray(parsed.leads) ? parsed.leads : [],
      conversations: parsed.conversations || {},
      processedEvents: Array.isArray(parsed.processedEvents) ? parsed.processedEvents : []
    };
  } catch (err) {
    console.error('Lỗi đọc db.json:', err.message);
    return { leads: [], conversations: {}, processedEvents: [] };
  }
}

function writeDb(db) {
  ensureDb();
  // Giữ tối đa 500 event ID gần nhất để chống trùng lặp webhook
  if (db.processedEvents && db.processedEvents.length > 500) {
    db.processedEvents = db.processedEvents.slice(-500);
  }
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

function formatMonthSheet(date = new Date()) {
  const vnDate = new Date(date.toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const mm = String(vnDate.getMonth() + 1).padStart(2, '0');
  const yyyy = vnDate.getFullYear();
  return `Tháng ${mm}/${yyyy}`;
}

function formatContactDate(date = new Date()) {
  const vnDate = new Date(date.toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const dd = String(vnDate.getDate()).padStart(2, '0');
  const mm = String(vnDate.getMonth() + 1).padStart(2, '0');
  const yyyy = vnDate.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function parseMonthSheetOrder(sheetName) {
  const m = String(sheetName || '').match(/(\d{1,2})\D+(\d{4})/);
  if (!m) return 0;
  return Number(m[2]) * 100 + Number(m[1]);
}

function getOrCreateConversation(conversationKey, meta = {}) {
  const db = readDb();
  if (!db.conversations[conversationKey]) {
    db.conversations[conversationKey] = {
      id: conversationKey,
      senderId: meta.senderId || conversationKey,
      senderName: meta.senderName || 'Khách hàng Fanpage',
      channel: meta.channel || 'facebook',
      state: {
        activeLeadId: null,
        part: '',
        machineBrandModel: '',
        buyerType: 'UNKNOWN', // UNKNOWN | INDIVIDUAL | COMPANY | SKIPPED
        companyName: '',
        address: '',
        phone: '',
        businessField: '',
        expectingPhone: false,
        isComplete: false
      },
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    writeDb(db);
  } else if (meta.senderName && db.conversations[conversationKey].senderName === 'Khách hàng Fanpage') {
    db.conversations[conversationKey].senderName = meta.senderName;
    writeDb(db);
  }
  return db.conversations[conversationKey];
}

function saveConversationUpdate(conversationKey, updater) {
  const db = readDb();
  const conv = db.conversations[conversationKey];
  if (!conv) return null;
  updater(conv);
  conv.updatedAt = new Date().toISOString();
  writeDb(db);
  return conv;
}

function resetConversation(conversationKey, meta = {}) {
  const db = readDb();
  delete db.conversations[conversationKey];
  writeDb(db);
  return getOrCreateConversation(conversationKey, meta);
}

function buildDemandText(state) {
  const part = (state.part || '').trim();
  const model = (state.machineBrandModel || '').trim();
  if (part && model && model !== 'SKIPPED') {
    // Tránh lặp nếu part đã chứa sẵn model
    if (part.toLowerCase().includes(model.toLowerCase())) {
      return part;
    }
    return `${part} (${model})`;
  }
  return part || (model && model !== 'SKIPPED' ? model : '');
}

function buildCompanyDisplay(state) {
  if (state.buyerType === 'COMPANY') {
    if (state.companyName && state.companyName !== 'SKIPPED') {
      return state.companyName;
    }
    return 'Công ty (chưa rõ tên)';
  }
  if (state.buyerType === 'INDIVIDUAL') {
    return 'Cá nhân';
  }
  if (state.buyerType === 'SKIPPED' || state.companyName === 'SKIPPED') {
    return 'Chưa xác định';
  }
  return '';
}

const GENERIC_SENDER_NAMES = new Set([
  'khách hàng fanpage',
  'khách bình luận',
  'khách fanpage',
  'khách test'
]);

function isMeaningfulSenderName(name) {
  if (!name || typeof name !== 'string') return false;
  const t = name.trim();
  return Boolean(t) && !GENERIC_SENDER_NAMES.has(t.toLowerCase());
}

/**
 * Tự động tạo dòng mới cho mỗi lượt nhu cầu mua hàng mới (không ghi đè lên đơn/lượt hỏi cũ),
 * và chỉ cập nhật bổ sung SĐT / Công ty / Địa chỉ trong cùng phiên hỏi đáp đang diễn ra (activeLeadId).
 */
function upsertLeadFromConversation(conv) {
  const state = conv.state || {};
  const demand = buildDemandText(state);
  const hasMeaningfulInfo = Boolean(demand || state.phone || state.companyName || (state.address && state.address !== 'SKIPPED'));
  if (!hasMeaningfulInfo) return null;

  const db = readDb();
  const currentMonth = formatMonthSheet();

  // Chỉ tìm dòng đang mở của đúng phiên hỏi đáp hiện tại (activeLeadId), KHÔNG ghi đè lên dòng cũ
  let lead = state.activeLeadId
    ? db.leads.find((l) => l.id === state.activeLeadId)
    : null;

  const companyDisplay = buildCompanyDisplay(state);
  const addressDisplay = state.address === 'SKIPPED' ? '' : (state.address || '');
  const cleanCustomerName = isMeaningfulSenderName(conv.senderName) ? conv.senderName.trim() : '';

  if (!lead) {
    lead = {
      id: `lead_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      conversationId: conv.id,
      channel: conv.channel || 'facebook',
      monthSheet: currentMonth,
      contactDate: formatContactDate(),
      customerName: cleanCustomerName,
      companyName: companyDisplay || (state.phone ? 'Chưa xác định' : ''),
      address: addressDisplay,
      phone: state.phone || '',
      businessField: state.businessField || '',
      demand: demand,
      consultant: '',
      consultReport: '',
      status: '',
      isComplete: Boolean(state.isComplete),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    db.leads.push(lead);

    // Gắn activeLeadId vào hội thoại để các câu trả lời SĐT / Địa chỉ kế tiếp điền vào đúng dòng này
    if (db.conversations[conv.id]) {
      db.conversations[conv.id].state.activeLeadId = lead.id;
    }
    conv.state.activeLeadId = lead.id;
  } else {
    if (cleanCustomerName && (!lead.customerName || !isMeaningfulSenderName(lead.customerName))) {
      lead.customerName = cleanCustomerName;
    }
    if (companyDisplay) {
      lead.companyName = companyDisplay;
    } else if (state.phone && !lead.companyName) {
      lead.companyName = 'Chưa xác định';
    }
    if (addressDisplay) lead.address = addressDisplay;
    if (state.phone) lead.phone = state.phone;
    if (state.businessField && !lead.businessField) lead.businessField = state.businessField;
    if (demand) lead.demand = demand;
    lead.isComplete = Boolean(state.isComplete);
    lead.updatedAt = new Date().toISOString();
  }

  writeDb(db);
  return lead;
}

function getAllLeadsGrouped() {
  const db = readDb();
  const currentMonth = formatMonthSheet();
  const sheetSet = new Set([currentMonth]);
  for (const lead of db.leads) {
    if (lead.monthSheet) sheetSet.add(lead.monthSheet);
  }

  const sheets = Array.from(sheetSet).sort(
    (a, b) => parseMonthSheetOrder(a) - parseMonthSheetOrder(b)
  );

  const bySheet = {};
  for (const sheet of sheets) {
    bySheet[sheet] = db.leads
      .filter((l) => l.monthSheet === sheet)
      .map((l, idx) => ({ ...l, stt: idx + 1 }));
  }

  return {
    currentMonth,
    sheets,
    bySheet,
    totalLeads: db.leads.length
  };
}

function createManualLead(payload) {
  const db = readDb();
  const monthSheet = (payload.monthSheet || formatMonthSheet()).trim();
  const lead = {
    id: `lead_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    conversationId: null,
    channel: 'manual',
    monthSheet,
    contactDate: payload.contactDate || formatContactDate(),
    customerName: payload.customerName || '',
    companyName: payload.companyName || '',
    address: payload.address || '',
    phone: payload.phone || '',
    businessField: payload.businessField || '',
    demand: payload.demand || '',
    consultant: payload.consultant || '',
    consultReport: payload.consultReport || '',
    status: payload.status || '',
    isComplete: Boolean(payload.phone),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  db.leads.push(lead);
  writeDb(db);
  return lead;
}

function updateLead(leadId, patch) {
  const db = readDb();
  const lead = db.leads.find((l) => l.id === leadId);
  if (!lead) return null;

  const editableFields = [
    'monthSheet',
    'contactDate',
    'customerName',
    'companyName',
    'address',
    'phone',
    'businessField',
    'demand',
    'consultant',
    'consultReport',
    'status'
  ];

  for (const key of editableFields) {
    if (patch[key] !== undefined) {
      lead[key] = String(patch[key]);
    }
  }
  lead.updatedAt = new Date().toISOString();
  writeDb(db);
  return lead;
}

function deleteLead(leadId) {
  const db = readDb();
  const idx = db.leads.findIndex((l) => l.id === leadId);
  if (idx === -1) return false;
  db.leads.splice(idx, 1);
  writeDb(db);
  return true;
}

function listConversations() {
  const db = readDb();
  return Object.values(db.conversations).sort(
    (a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)
  );
}

function getConversation(id) {
  const db = readDb();
  return db.conversations[id] || null;
}

function markEventProcessed(eventId) {
  if (!eventId) return false;
  const db = readDb();
  if (db.processedEvents.includes(eventId)) {
    return true; // Đã xử lý rồi
  }
  db.processedEvents.push(eventId);
  writeDb(db);
  return false;
}

/**
 * Đồng nhất ID hội thoại giữa Commenter ID và Messenger PSID trả về từ Private Reply,
 * đảm bảo khi khách trả lời tin nhắn riêng trong Messenger thì nối tiếp đúng hội thoại & dòng khách đó.
 */
function rekeyConversationToPsid(oldConvKey, psid, discoveredName = '') {
  if (!oldConvKey || !psid) return null;
  const newConvKey = `fb_${psid}`;
  const db = readDb();
  const cleanDiscovered = isMeaningfulSenderName(discoveredName) ? discoveredName.trim() : '';

  if (oldConvKey !== newConvKey) {
    const oldConv = db.conversations[oldConvKey];
    if (oldConv) {
      if (!db.conversations[newConvKey]) {
        db.conversations[newConvKey] = {
          ...oldConv,
          id: newConvKey,
          senderId: psid,
          senderName: cleanDiscovered || oldConv.senderName
        };
      } else {
        const target = db.conversations[newConvKey];
        if (cleanDiscovered) target.senderName = cleanDiscovered;
        target.state = { ...target.state, ...oldConv.state };
        target.messages = [...(target.messages || []), ...(oldConv.messages || [])];
        target.updatedAt = new Date().toISOString();
      }
      delete db.conversations[oldConvKey];
    }
  } else if (cleanDiscovered && db.conversations[newConvKey]) {
    db.conversations[newConvKey].senderName = cleanDiscovered;
  }

  let updatedLead = null;
  const activeLeadId = db.conversations[newConvKey]?.state?.activeLeadId;
  for (const lead of db.leads) {
    if (lead.conversationId === oldConvKey || (activeLeadId && lead.id === activeLeadId)) {
      lead.conversationId = newConvKey;
      if (cleanDiscovered && (!lead.customerName || !isMeaningfulSenderName(lead.customerName))) {
        lead.customerName = cleanDiscovered;
      }
      updatedLead = lead;
    }
  }

  writeDb(db);
  return updatedLead;
}

module.exports = {
  formatMonthSheet,
  formatContactDate,
  parseMonthSheetOrder,
  getOrCreateConversation,
  saveConversationUpdate,
  resetConversation,
  upsertLeadFromConversation,
  getAllLeadsGrouped,
  createManualLead,
  updateLead,
  deleteLead,
  listConversations,
  getConversation,
  markEventProcessed,
  rekeyConversationToPsid
};
