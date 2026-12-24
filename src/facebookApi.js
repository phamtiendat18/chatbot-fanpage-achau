const GRAPH_API_BASE = 'https://graph.facebook.com/v21.0';

const GENERIC_NAMES = new Set([
  'khách hàng fanpage',
  'khách bình luận',
  'khách test',
  'khách fanpage',
  'user',
  'facebook user'
]);

function isRealCustomerName(name) {
  if (!name || typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (!trimmed) return false;
  return !GENERIC_NAMES.has(trimmed.toLowerCase());
}

/**
 * Lấy tên gọi ngắn tự nhiên theo văn phong Việt Nam cho tin nhắn Inbox.
 * VD: "Phạm Tiến Đạt" -> "Đạt", "Nguyễn Thái" -> "Thái", "Anh Hùng" -> "Hùng"
 */
function extractShortGivenName(fullName) {
  if (!isRealCustomerName(fullName)) return '';
  let cleaned = fullName.trim().replace(/^(anh|chị|bác|chú|em|mr\.?|ms\.?)\s+/iu, '').trim();
  if (!cleaned) return '';
  const parts = cleaned.split(/\s+/);
  return parts[parts.length - 1];
}

async function fetchParticipantNameFromConversations(psid, pageAccessToken) {
  if (!pageAccessToken || !psid) return '';
  try {
    // 1. Truy vấn trực tiếp thread của PSID đó
    const byUserUrl = `${GRAPH_API_BASE}/me/conversations?user_id=${encodeURIComponent(psid)}&fields=participants&access_token=${encodeURIComponent(pageAccessToken)}`;
    const r1 = await fetch(byUserUrl);
    if (r1.ok) {
      const d1 = await r1.json();
      for (const conv of d1.data || []) {
        const found = (conv.participants?.data || []).find((p) => String(p.id) === String(psid));
        if (found && found.name) return found.name;
      }
    }

    // 2. Dự phòng: quét 10 hội thoại mới nhất của Fanpage
    const listUrl = `${GRAPH_API_BASE}/me/conversations?fields=participants&limit=10&access_token=${encodeURIComponent(pageAccessToken)}`;
    const r2 = await fetch(listUrl);
    if (r2.ok) {
      const d2 = await r2.json();
      for (const conv of d2.data || []) {
        const found = (conv.participants?.data || []).find((p) => String(p.id) === String(psid));
        if (found && found.name) return found.name;
      }
    }
  } catch (_) {
    // Bỏ qua nếu không lấy được
  }
  return '';
}

async function fetchFacebookUserName(psid, pageAccessToken) {
  if (!pageAccessToken || !psid) return '';
  try {
    const url = `${GRAPH_API_BASE}/${encodeURIComponent(psid)}?fields=name&access_token=${encodeURIComponent(pageAccessToken)}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      if (data.name) return data.name;
    }
  } catch (_) {
    // Chuyển sang lấy từ danh sách participants hội thoại
  }
  return fetchParticipantNameFromConversations(psid, pageAccessToken);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendTypingIndicator(recipientId, pageAccessToken, on = true) {
  if (!pageAccessToken || !recipientId) return;
  try {
    const url = `${GRAPH_API_BASE}/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: { id: recipientId },
        sender_action: on ? 'typing_on' : 'typing_off'
      })
    });
  } catch (_) {
    // Bỏ qua lỗi hiệu ứng đang gõ nếu có
  }
}

async function sendMessengerText(recipientId, text, pageAccessToken) {
  if (!pageAccessToken || !text) return null;
  const url = `${GRAPH_API_BASE}/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { id: recipientId },
      messaging_type: 'RESPONSE',
      message: { text }
    })
  });
  const body = await res.text();
  if (!res.ok) {
    console.error('[FB API] Lỗi gửi tin nhắn Messenger:', res.status, body.slice(0, 300));
    return null;
  }
  try {
    return JSON.parse(body);
  } catch (_) {
    return null;
  }
}

/**
 * Gửi lần lượt 1 hoặc 2 tin nhắn ngắn kèm hiệu ứng đang gõ phím ("...") như người trực page thật.
 */
async function sendMessengerBubbles(recipientId, messages, pageAccessToken) {
  const list = Array.isArray(messages) ? messages.filter(Boolean) : [messages].filter(Boolean);
  const sentIds = [];
  for (let i = 0; i < list.length; i++) {
    await sendTypingIndicator(recipientId, pageAccessToken, true);
    await sleep(i === 0 ? 600 : 850);
    const sent = await sendMessengerText(recipientId, list[i], pageAccessToken);
    if (sent && sent.message_id) {
      sentIds.push(sent.message_id);
    }
  }
  return sentIds;
}

/**
 * Trả lời bình luận công khai dưới bài viết Fanpage CÓ TAG TÊN KHÁCH (@[fromId]).
 * - Tự động gửi cú pháp @[fromId] để tạo thẻ tag tên khách màu xanh trên Facebook.
 * - Ngay sau khi đăng, kiểm tra lại comment vừa tạo: nếu Facebook không chuyển @[fromId] thành thẻ tag
 *   (do cài đặt quyền riêng tư của nick khách), hệ thống tự động sửa ngay thành tên thật của khách
 *   để khách không bao giờ thấy dãy số ID thô.
 */
async function replyToPostCommentPublic(targetCommentId, pageAccessToken, { fromId = '', fromName = '' } = {}) {
  if (!pageAccessToken || !targetCommentId) return;

  const hasRealName = isRealCustomerName(fromName);
  const cleanDisplayName = hasRealName ? fromName.trim().replace(/^anh\s+/iu, '') : '';

  const fallbackNamedText = cleanDisplayName
    ? `Dạ, anh ${cleanDisplayName} kiểm tra phần tin nhắn chờ giúp em nhé ạ.`
    : 'Dạ, anh kiểm tra phần tin nhắn chờ giúp em nhé ạ.';

  const postUrl = `${GRAPH_API_BASE}/${encodeURIComponent(targetCommentId)}/comments?access_token=${encodeURIComponent(pageAccessToken)}`;

  // 1. Thử đăng kèm thẻ tag @[fromId] chuẩn Graph API nếu có ID người bình luận
  if (fromId) {
    const taggedMessage = `Dạ, anh @[${fromId}] kiểm tra phần tin nhắn chờ giúp em nhé ạ.`;
    const res = await fetch(postUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: taggedMessage })
    });

    if (res.ok) {
      const created = await res.json();
      if (created && created.id) {
        try {
          const checkUrl = `${GRAPH_API_BASE}/${encodeURIComponent(created.id)}?fields=message,message_tags&access_token=${encodeURIComponent(pageAccessToken)}`;
          const checkRes = await fetch(checkUrl);
          if (checkRes.ok) {
            const checkData = await checkRes.json();
            // Nếu Facebook giữ nguyên ký tự "@[" mà không biến thành thẻ tag -> sửa ngay thành tên chữ sạch đẹp
            if (String(checkData.message || '').includes('@[')) {
              const updateUrl = `${GRAPH_API_BASE}/${encodeURIComponent(created.id)}?access_token=${encodeURIComponent(pageAccessToken)}`;
              await fetch(updateUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: fallbackNamedText })
              });
            }
          }
        } catch (_) {
          // Bỏ qua nếu không cần sửa
        }
      }
      return;
    }
  }

  // 2. Dự phòng: đăng câu trả lời gọi thẳng họ tên khách nếu không tag bằng ID được
  const resFallback = await fetch(postUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: fallbackNamedText })
  });
  if (!resFallback.ok) {
    const body = await resFallback.text();
    console.error('[FB API] Lỗi trả lời bình luận công khai:', resFallback.status, body.slice(0, 300));
  }
}

async function sendPrivateReplyToComment(commentId, text, pageAccessToken) {
  if (!pageAccessToken || !text || !commentId) return null;
  // Graph API v19+ dùng endpoint /me/messages với recipient: { comment_id } thay cho /private_replies cũ
  const url = `${GRAPH_API_BASE}/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { comment_id: commentId },
      message: { text }
    })
  });
  const bodyText = await res.text();
  if (!res.ok) {
    console.error('[FB API] Lỗi gửi tin nhắn riêng từ bình luận:', res.status, bodyText.slice(0, 300));
    return null;
  }
  try {
    const parsed = JSON.parse(bodyText);
    console.log(`[FB API] Đã gửi tin nhắn riêng từ bình luận tới PSID ${parsed.recipient_id || ''}`);
    return parsed; // { recipient_id, message_id }
  } catch (_) {
    return null;
  }
}

/**
 * Tự động nâng cấp User Token tạm thời (1 giờ từ Graph API Explorer) thành
 * PAGE ACCESS TOKEN VĨNH VIỄN (expires_at = 0, không bao giờ hết hạn) nếu có App ID + App Secret.
 */
async function resolvePageAccessToken(inputToken, preferredPageId = '', appId = '', appSecret = '') {
  if (!inputToken) return { token: '', pageId: preferredPageId, isPermanent: false };
  let workingUserOrPageToken = inputToken;

  try {
    // Bước 1: Nếu có đủ App ID và App Secret, đổi User Token 1 giờ -> Long-Lived User Token (60 ngày)
    if (appId && appSecret) {
      const exchangeUrl =
        `${GRAPH_API_BASE}/oauth/access_token?grant_type=fb_exchange_token` +
        `&client_id=${encodeURIComponent(appId)}` +
        `&client_secret=${encodeURIComponent(appSecret)}` +
        `&fb_exchange_token=${encodeURIComponent(inputToken)}`;
      const exRes = await fetch(exchangeUrl);
      if (exRes.ok) {
        const exData = await exRes.json();
        if (exData && exData.access_token) {
          workingUserOrPageToken = exData.access_token;
          console.log('[FB API] Đã nâng cấp lên Long-Lived User Token thành công.');
        }
      }
    }

    // Bước 2: Gọi /me/accounts bằng Long-Lived User Token -> Facebook sẽ cấp Page Access Token VĨNH VIỄN (expires_at = 0)
    const meRes = await fetch(
      `${GRAPH_API_BASE}/me/accounts?access_token=${encodeURIComponent(workingUserOrPageToken)}`
    );
    if (!meRes.ok) {
      return { token: workingUserOrPageToken, pageId: preferredPageId, isPermanent: false };
    }
    const data = await meRes.json();
    const pages = data.data || [];
    if (pages.length === 0) {
      return { token: workingUserOrPageToken, pageId: preferredPageId, isPermanent: false };
    }
    const matched = (preferredPageId && pages.find((p) => p.id === preferredPageId)) || pages[0];
    if (matched && matched.access_token) {
      const statusInfo = await inspectFacebookToken(matched.access_token);
      console.log(
        `[FB API] Đã lấy Page Access Token của trang "${matched.name}" (${matched.id}) - Vĩnh viễn: ${statusInfo.isPermanent}`
      );
      return {
        token: matched.access_token,
        pageId: matched.id,
        isPermanent: statusInfo.isPermanent
      };
    }
  } catch (_) {
    // Giữ nguyên token gốc nếu đã là Page Token
  }
  return { token: workingUserOrPageToken, pageId: preferredPageId, isPermanent: false };
}

/**
 * Kiểm tra trạng thái sống / hết hạn / vĩnh viễn của Facebook Token hiện tại.
 */
async function inspectFacebookToken(token) {
  if (!token) {
    return { valid: false, status: 'EMPTY', label: 'Chưa nhập Facebook Token', isPermanent: false };
  }
  try {
    const dbgRes = await fetch(
      `${GRAPH_API_BASE}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(token)}`
    );
    if (!dbgRes.ok) {
      return {
        valid: false,
        status: 'EXPIRED',
        label: 'Facebook Token đã hết hạn — Cần tạo lại mã Vĩnh viễn',
        isPermanent: false
      };
    }
    const dbg = await dbgRes.json();
    const info = dbg.data || {};
    if (!info.is_valid) {
      return {
        valid: false,
        status: 'EXPIRED',
        label: 'Facebook Token đã hết hạn — Cần tạo lại mã Vĩnh viễn',
        isPermanent: false
      };
    }
    const expiresAt = Number(info.expires_at || 0);
    if (expiresAt === 0) {
      return {
        valid: true,
        status: 'PERMANENT',
        label: 'Facebook Token Vĩnh viễn (Không bao giờ hết hạn)',
        isPermanent: true,
        type: info.type
      };
    }
    const minsLeft = Math.max(0, Math.round((expiresAt * 1000 - Date.now()) / 60000));
    return {
      valid: true,
      status: 'TEMPORARY',
      label: `Token tạm thời (còn ~${minsLeft} phút — Hãy điền thêm App Secret để đổi sang Vĩnh viễn)`,
      isPermanent: false,
      expiresAt,
      type: info.type
    };
  } catch (_) {
    return { valid: false, status: 'UNKNOWN', label: 'Không kiểm tra được Facebook Token', isPermanent: false };
  }
}

module.exports = {
  GRAPH_API_BASE,
  isRealCustomerName,
  extractShortGivenName,
  fetchParticipantNameFromConversations,
  fetchFacebookUserName,
  sendMessengerText,
  sendMessengerBubbles,
  replyToPostCommentPublic,
  sendPrivateReplyToComment,
  resolvePageAccessToken,
  inspectFacebookToken
};
