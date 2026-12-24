const express = require('express');
const { getSettings } = require('./config');
const { handleCustomerTurn } = require('./chatController');

const router = express.Router();

/**
 * Cổng kết nối đa năng cho các nền tảng đối tác đã được Meta duyệt sẵn:
 * - Botcake.io (Pancake) -> Khối "HTTP Request"
 * - Fchat.vn             -> Khối "Json API"
 * - ManyChat             -> Khối "External Request" hoặc "Dynamic Block"
 *
 * Giúp Fanpage chạy thực tế cho 100% khách lạ ngay lập tức mà không cần chờ Meta xét duyệt App.
 */
async function handlePartnerRequest(req, res) {
  try {
    const body = req.body || {};
    const query = req.query || {};
    const settings = getSettings();

    // Kiểm tra mã bảo mật nếu người dùng có truyền secret
    const providedSecret =
      body.secret || query.secret || req.headers['x-partner-secret'] || '';
    if (
      providedSecret &&
      settings.fbVerifyToken &&
      providedSecret !== settings.fbVerifyToken
    ) {
      return res.status(403).json({ ok: false, error: 'Sai mã secret xác thực.' });
    }

    const rawSenderId = String(
      body.sender_id ||
        body.psid ||
        body.user_id ||
        body.fb_id ||
        query.sender_id ||
        query.psid ||
        'guest_' + Date.now()
    ).trim();

    const senderName = String(
      body.sender_name ||
        body.full_name ||
        body.name ||
        body.customer_name ||
        query.sender_name ||
        query.full_name ||
        'Khách hàng Fanpage'
    ).trim();

    const text = String(
      body.text ||
        body.message ||
        body.last_input_text ||
        body.user_message ||
        body.comment ||
        query.text ||
        ''
    ).trim();

    const source =
      String(body.source || query.source || 'inbox').toLowerCase() === 'comment'
        ? 'comment'
        : 'inbox';

    const postContext = String(body.post_context || body.post_title || '').trim();
    const format = String(query.format || body.format || 'universal').toLowerCase();

    if (!text) {
      return res.json({
        ok: true,
        messages: [],
        reply_1: '',
        reply_2: '',
        has_reply_2: false
      });
    }

    const out = await handleCustomerTurn({
      conversationKey: `partner_${rawSenderId}`,
      senderId: rawSenderId,
      senderName,
      text,
      source,
      channel: 'facebook',
      postContext
    });

    const bubbles =
      source === 'comment'
        ? [out.privateReplyForComment].filter(Boolean)
        : Array.isArray(out.replyMessages) && out.replyMessages.length > 0
        ? out.replyMessages
        : [out.replyToCustomer].filter(Boolean);

    // 1. Định dạng Dynamic Block v2 riêng của ManyChat (nếu gắn ?format=manychat)
    if (format === 'manychat') {
      return res.json({
        version: 'v2',
        content: {
          messages: bubbles.map((b) => ({ type: 'text', text: b }))
        }
      });
    }

    // 2. Định dạng riêng của Fchat Json API (chỉ nhận mảng { messages: [{ text }] })
    if (format === 'fchat') {
      return res.json({
        messages: bubbles.map((b) => ({ text: b }))
      });
    }

    // 3. Định dạng Universal (dùng cho Botcake.io HTTP Request, ManyChat External Request, Pancake, Make, n8n...)
    return res.json({
      ok: true,
      mode: out.mode,
      model: out.model,
      reply_1: bubbles[0] || '',
      reply_2: bubbles[1] || '',
      has_reply_2: Boolean(bubbles[1]),
      full_reply: bubbles.join('\n'),
      public_comment_reply: out.publicReply || '',
      private_inbox_reply: out.privateReplyForComment || '',
      messages: bubbles.map((b) => ({ text: b }))
    });
  } catch (err) {
    console.error('[Partner Webhook Error]:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
}

router.post('/', handlePartnerRequest);
router.get('/', handlePartnerRequest);

module.exports = router;
