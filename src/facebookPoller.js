const { getSettings } = require('./config');
const { markEventProcessed, rekeyConversationToPsid } = require('./store');
const { handleCustomerTurn } = require('./chatController');
const { syncLeadToGoogleSheets } = require('./googleSheetsSync');
const {
  GRAPH_API_BASE,
  isRealCustomerName,
  fetchParticipantNameFromConversations,
  sendMessengerBubbles,
  replyToPostCommentPublic,
  sendPrivateReplyToComment
} = require('./facebookApi');

let isPollingInbox = false;
let isPollingFeed = false;

/**
 * Quét trực tiếp hộp thư Fanpage qua Graph API mỗi 3 giây.
 */
async function pollFanpageInbox() {
  if (isPollingInbox) return;
  const settings = getSettings();
  const token = settings.fbPageAccessToken;
  if (!token || token === 'none' || token === '-') return;

  isPollingInbox = true;
  try {
    const url = `${GRAPH_API_BASE}/me/conversations?fields=participants,updated_time,messages.limit(4){id,message,from,created_time}&limit=10&access_token=${encodeURIComponent(token)}`;
    const res = await fetch(url);
    if (!res.ok) return;

    const data = await res.json();
    const pageId = settings.fbPageId || '';
    const nowMs = Date.now();

    for (const thread of data.data || []) {
      const msgs = (thread.messages?.data || []).slice().reverse();
      if (msgs.length === 0) continue;

      const newestMsg = msgs[msgs.length - 1];
      const newestFromId = String(newestMsg?.from?.id || '');
      if (pageId && newestFromId === pageId) {
        for (const m of msgs) {
          if (m.id) markEventProcessed(`mid_${m.id}`);
        }
        continue;
      }

      for (const msg of msgs) {
        if (!msg.id) continue;
        const fromId = String(msg.from?.id || '');
        const fromName = msg.from?.name || 'Khách hàng Fanpage';

        if ((pageId && fromId === pageId) || !fromId) {
          markEventProcessed(`mid_${msg.id}`);
          continue;
        }

        const createdMs = msg.created_time ? new Date(msg.created_time).getTime() : nowMs;
        if (nowMs - createdMs > 45 * 60 * 1000) {
          markEventProcessed(`mid_${msg.id}`);
          continue;
        }

        const text = (msg.message || '').trim();
        if (!text) {
          markEventProcessed(`mid_${msg.id}`);
          continue;
        }

        if (markEventProcessed(`mid_${msg.id}`)) continue;

        console.log(`[Fanpage Inbox] Tin mới từ ${fromName}: "${text}"`);
        const out = await handleCustomerTurn({
          conversationKey: `fb_${fromId}`,
          senderId: fromId,
          senderName: fromName,
          text,
          source: 'inbox',
          channel: 'facebook'
        });

        if (out.replyMessages && out.replyMessages.length > 0) {
          const sentMids = await sendMessengerBubbles(fromId, out.replyMessages, token);
          for (const smid of sentMids) {
            markEventProcessed(`mid_${smid}`);
          }
          console.log(`[Fanpage Inbox] Đã trả lời ${fromName}: ${JSON.stringify(out.replyMessages)}`);
        }
      }
    }
  } catch (err) {
    console.error('[FB Poller Inbox Error]:', err.message);
  } finally {
    isPollingInbox = false;
  }
}

async function processSingleCommentItem({ cmt, replyTargetCommentId, postText, pageId, token, nowMs }) {
  if (!cmt || !cmt.id) return;
  const fromId = String(cmt.from?.id || '');
  const fromName = cmt.from?.name || 'Khách bình luận';
  const text = (cmt.message || '').trim();

  if (!text || (pageId && fromId === pageId)) {
    markEventProcessed(`cmt_${cmt.id}`);
    return;
  }

  // Nếu dưới bình luận này đã có bình luận trả lời của chính Fanpage rồi thì đánh dấu đã xử lý luôn
  const subReplies = cmt.comments?.data || [];
  if (pageId && subReplies.some((r) => String(r.from?.id || '') === pageId)) {
    markEventProcessed(`cmt_${cmt.id}`);
    // Vẫn kiểm tra các bình luận mới của khách nằm phía sau câu trả lời cuối cùng của Page trong luồng con
  }

  const createdMs = cmt.created_time ? new Date(cmt.created_time).getTime() : nowMs;
  if (nowMs - createdMs > 45 * 60 * 1000) {
    markEventProcessed(`cmt_${cmt.id}`);
    return;
  }

  if (markEventProcessed(`cmt_${cmt.id}`)) return;

  console.log(`[Fanpage Comment] Bình luận mới từ ${fromName}: "${text}"`);
  const convKey = fromId ? `fb_${fromId}` : `fb_cmt_${cmt.id}`;
  const out = await handleCustomerTurn({
    conversationKey: convKey,
    senderId: fromId || cmt.id,
    senderName: fromName,
    text,
    source: 'comment',
    channel: 'facebook',
    postContext: postText
  });

  let resolvedFromId = fromId;
  let resolvedFromName = fromName;

  // 1. Gửi tin nhắn riêng (Private Reply) TRƯỚC để lấy PSID thật của khách (ngay cả khi Facebook ẩn cmt.from ở chế độ Phát triển)
  if (out.isPurchaseRelatedComment && out.privateReplyForComment) {
    const privRes = await sendPrivateReplyToComment(cmt.id, out.privateReplyForComment, token);
    if (privRes) {
      if (privRes.message_id) markEventProcessed(`mid_${privRes.message_id}`);
      if (privRes.recipient_id) {
        resolvedFromId = String(privRes.recipient_id);
        if (!isRealCustomerName(resolvedFromName)) {
          const discovered = await fetchParticipantNameFromConversations(resolvedFromId, token);
          if (discovered) {
            resolvedFromName = discovered;
            console.log(`[Fanpage Comment] Đã tìm thấy tên thật người bình luận: "${resolvedFromName}"`);
          }
        }
        const updatedLead = rekeyConversationToPsid(convKey, resolvedFromId, resolvedFromName);
        if (updatedLead && isRealCustomerName(resolvedFromName)) {
          await syncLeadToGoogleSheets(updatedLead, 'upsert');
        }
      }
    }
  }

  // 2. Sau khi đã có tên & ID thật của khách -> Đăng trả lời bình luận công khai CÓ TAG TÊN KHÁCH!
  if (out.publicReply) {
    await replyToPostCommentPublic(replyTargetCommentId, token, {
      fromId: resolvedFromId,
      fromName: resolvedFromName
    });
  }
}

/**
 * Quét bình luận mới (cả cấp 1 lẫn bình luận trả lời cấp 2) dưới bài đăng Fanpage mỗi 5 giây.
 */
async function pollFanpageComments() {
  if (isPollingFeed) return;
  const settings = getSettings();
  const token = settings.fbPageAccessToken;
  if (!token || token === 'none' || token === '-') return;

  isPollingFeed = true;
  try {
    const targetNode = settings.fbPageId || 'me';
    const fields =
      'id,message,comments.order(reverse_chronological).limit(15){id,message,from,created_time,comments.limit(6){id,message,from,created_time}}';
    let url = `${GRAPH_API_BASE}/${encodeURIComponent(targetNode)}/published_posts?fields=${encodeURIComponent(fields)}&limit=5&access_token=${encodeURIComponent(token)}`;
    let res = await fetch(url);
    if (!res.ok) {
      const fallbackFields =
        'id,message,comments.limit(15){id,message,from,created_time,comments.limit(6){id,message,from,created_time}}';
      url = `${GRAPH_API_BASE}/${encodeURIComponent(targetNode)}/published_posts?fields=${encodeURIComponent(fallbackFields)}&limit=5&access_token=${encodeURIComponent(token)}`;
      res = await fetch(url);
      if (!res.ok) return;
    }

    const data = await res.json();
    const pageId = settings.fbPageId || '';
    const nowMs = Date.now();

    for (const post of data.data || []) {
      const postText = (post.message || '').slice(0, 160);
      const topComments = (post.comments?.data || []).slice().reverse();

      for (const topCmt of topComments) {
        await processSingleCommentItem({
          cmt: topCmt,
          replyTargetCommentId: topCmt.id,
          postText,
          pageId,
          token,
          nowMs
        });

        // Kiểm tra cả các bình luận con khách trả lời tiếp bên trong luồng comment đó
        const childComments = (topCmt.comments?.data || []).slice().reverse();
        for (const childCmt of childComments) {
          await processSingleCommentItem({
            cmt: childCmt,
            replyTargetCommentId: topCmt.id, // Facebook quy định chỉ có 1 cấp reply -> đăng vào topCmt.id và tag tên khách
            postText,
            pageId,
            token,
            nowMs
          });
        }
      }
    }
  } catch (_) {
    // Bỏ qua nếu token chưa mở quyền đọc bài viết
  } finally {
    isPollingFeed = false;
  }
}

function startFacebookPoller() {
  setInterval(pollFanpageInbox, 3000);
  setInterval(pollFanpageComments, 5000);
  setTimeout(pollFanpageInbox, 1000);
  setTimeout(pollFanpageComments, 2000);
}

module.exports = {
  startFacebookPoller
};
