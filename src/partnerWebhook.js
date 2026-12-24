const express = require('express');
const { getSettings } = require('./config');
const { handleCustomerTurn } = require('./chatController');

const router = express.Router();

/**
 * Cổng kết nối chuẩn cho Botcake.io (Dynamic Block & HTTP Request), ManyChat và Fchat.
 * Tự động đọc cả dữ liệu Full Subscriber Data của Botcake lẫn Body JSON tùy chỉnh.
 */
async function handlePartnerRequest(req, res) {
  try {
    const body = req.body || {};
    const query = req.query || {};
    const settings = getSettings();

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
        body.id ||
        body.sender?.id ||
        query.sender_id ||
        query.psid ||
        'guest_' + Date.now()
    ).trim();

    const combinedFirstLast = [body.first_name, body.last_name]
      .filter(Boolean)
      .join(' ')
      .trim();

    const senderName = String(
      body.sender_name ||
        body.full_name ||
        body.name ||
        combinedFirstLast ||
        body.custom_fields?.full_name ||
        body.customer_name ||
        query.sender_name ||
        query.full_name ||
        'Khách hàng Fanpage'
    ).trim();

    const text = String(
      body.text ||
        body.last_input_text ||
        body.message ||
        body.user_message ||
        body.comment ||
        body.comment_message ||
        body.last_comment ||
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
        version: 'v2',
        content: { messages: [] },
        messages: [],
        ok: true,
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

    if (format === 'fchat') {
      return res.json({
        messages: bubbles.map((b) => ({ text: b }))
      });
    }

    // Trả về đồng thời chuẩn Dynamic Block v2 của Botcake/ManyChat VÀ các biến lẻ cho HTTP Request
    return res.json({
      version: 'v2',
      content: {
        messages: bubbles.map((b) => ({ type: 'text', text: b }))
      },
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
