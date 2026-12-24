const crypto = require('crypto');
const express = require('express');
const { getSettings } = require('./config');
const { markEventProcessed, getConversation, rekeyConversationToPsid } = require('./store');
const { handleCustomerTurn } = require('./chatController');
const { syncLeadToGoogleSheets } = require('./googleSheetsSync');
const {
  isRealCustomerName,
  fetchParticipantNameFromConversations,
  fetchFacebookUserName,
  sendMessengerBubbles,
  replyToPostCommentPublic,
  sendPrivateReplyToComment
} = require('./facebookApi');

const router = express.Router();

function verifyFacebookSignature(req) {
  const settings = getSettings();
  if (!settings.fbAppSecret) return true;

  const signature = req.headers['x-hub-signature-256'];
  if (!signature || !req.rawBody) return false;

  const expected =
    'sha256=' +
    crypto.createHmac('sha256', settings.fbAppSecret).update(req.rawBody).digest('hex');

  try {
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  } catch (_) {
    return false;
  }
}

// 1. Xác thực Webhook với Meta Developer (GET /webhook)
router.get('/', (req, res) => {
  const settings = getSettings();
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === settings.fbVerifyToken) {
    console.log('[Facebook Webhook] Xác thực thành công.');
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// 2. Nhận sự kiện Tin nhắn Inbox & Bình luận bài viết Fanpage (POST /webhook)
router.post('/', (req, res) => {
  if (!verifyFacebookSignature(req)) {
    console.warn('[Facebook Webhook] Chữ ký X-Hub-Signature-256 không hợp lệ.');
    return res.sendStatus(403);
  }

  const body = req.body;
  if (body.object !== 'page') {
    return res.sendStatus(404);
  }

  res.status(200).send('EVENT_RECEIVED');

  const settings = getSettings();
  const pageAccessToken = settings.fbPageAccessToken;

  (async () => {
    for (const entry of body.entry || []) {
      const pageId = settings.fbPageId || String(entry.id || '');

      // A. Xử lý tin nhắn hộp thư Messenger (entry.messaging)
      for (const event of entry.messaging || []) {
        if (!event.message || event.message.is_echo) continue;
        const text = (event.message.text || '').trim();
        if (!text) continue;

        const mid = event.message.mid;
        if (mid && markEventProcessed(`mid_${mid}`)) continue;

        const senderId = event.sender?.id;
        if (!senderId || senderId === pageId) continue;

        const convKey = `fb_${senderId}`;
        const existingConv = getConversation(convKey);
        let senderName = existingConv?.senderName || '';
        if (!senderName || senderName === 'Khách hàng Fanpage') {
          senderName = await fetchFacebookUserName(senderId, pageAccessToken);
        }

        try {
          const out = await handleCustomerTurn({
            conversationKey: convKey,
            senderId,
            senderName: senderName || 'Khách hàng Fanpage',
            text,
            source: 'inbox',
            channel: 'facebook'
          });

          if (out.replyMessages && out.replyMessages.length > 0) {
            const sentMids = await sendMessengerBubbles(senderId, out.replyMessages, pageAccessToken);
            for (const smid of sentMids) {
              markEventProcessed(`mid_${smid}`);
            }
          }
        } catch (err) {
          console.error('[Webhook Inbox Error]:', err.message);
        }
      }

      // B. Xử lý bình luận dưới bài viết Fanpage (entry.changes -> field === 'feed')
      for (const change of entry.changes || []) {
        if (change.field !== 'feed') continue;
        const val = change.value || {};
        if (val.item !== 'comment' || val.verb !== 'add') continue;

        const commentId = val.comment_id;
        // Nếu khách trả lời vào 1 luồng bình luận con (parent_id khác post_id), cần đăng reply vào comment cha cấp 1
        const parentId = val.parent_id && val.parent_id !== val.post_id ? val.parent_id : commentId;
        const messageText = (val.message || '').trim();
        const fromId = String(val.from?.id || '');
        const fromName = val.from?.name || 'Khách bình luận';

        if (!commentId || !messageText) continue;
        if (fromId && (fromId === pageId || fromId === String(entry.id || ''))) continue;
        if (markEventProcessed(`cmt_${commentId}`)) continue;

        const convKey = fromId ? `fb_${fromId}` : `fb_cmt_${commentId}`;

        try {
          const out = await handleCustomerTurn({
            conversationKey: convKey,
            senderId: fromId || commentId,
            senderName: fromName,
            text: messageText,
            source: 'comment',
            channel: 'facebook'
          });

          let resolvedFromId = fromId;
          let resolvedFromName = fromName;

          // 1. Gửi tin nhắn riêng trước để lấy PSID & tên thật của khách nếu Facebook ẩn from trên comment
          if (out.isPurchaseRelatedComment && out.privateReplyForComment) {
            const privRes = await sendPrivateReplyToComment(commentId, out.privateReplyForComment, pageAccessToken);
            if (privRes) {
              if (privRes.message_id) markEventProcessed(`mid_${privRes.message_id}`);
              if (privRes.recipient_id) {
                resolvedFromId = String(privRes.recipient_id);
                if (!isRealCustomerName(resolvedFromName)) {
                  const discovered = await fetchParticipantNameFromConversations(resolvedFromId, pageAccessToken);
                  if (discovered) resolvedFromName = discovered;
                }
                const updatedLead = rekeyConversationToPsid(convKey, resolvedFromId, resolvedFromName);
                if (updatedLead && isRealCustomerName(resolvedFromName)) {
                  await syncLeadToGoogleSheets(updatedLead, 'upsert');
                }
              }
            }
          }

          // 2. Đăng trả lời công khai dưới bình luận CÓ TAG TÊN KHÁCH
          if (out.publicReply) {
            await replyToPostCommentPublic(parentId, pageAccessToken, {
              fromId: resolvedFromId,
              fromName: resolvedFromName
            });
          }
        } catch (err) {
          console.error('[Webhook Comment Error]:', err.message);
        }
      }
    }
  })();
});

module.exports = router;
