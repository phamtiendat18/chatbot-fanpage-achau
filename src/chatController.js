const crypto = require('crypto');
const {
  getOrCreateConversation,
  saveConversationUpdate,
  upsertLeadFromConversation
} = require('./store');
const { processCustomerInput } = require('./geminiService');
const { syncLeadToGoogleSheets } = require('./googleSheetsSync');

// Hàng đợi xử lý tuần tự theo từng khách hàng (tránh xung đột khi khách nhắn 2-3 tin liên tiếp)
const conversationQueues = new Map();

function enqueueForConversation(conversationKey, taskFn) {
  const previous = conversationQueues.get(conversationKey) || Promise.resolve();
  const next = previous
    .catch(() => {})
    .then(taskFn)
    .finally(() => {
      if (conversationQueues.get(conversationKey) === next) {
        conversationQueues.delete(conversationKey);
      }
    });
  conversationQueues.set(conversationKey, next);
  return next;
}

const CLOSING_ACK_REGEX = /^(ok|oke|okay|vâng|vang|dạ|da|ừ|uh|cảm ơn|cam on|cám ơn|thank|thanks|tks|rồi|roi)(?![\p{L}\p{N}])/iu;

function createBlankInquiryState() {
  return {
    activeLeadId: null,
    part: '',
    machineBrandModel: '',
    buyerType: 'UNKNOWN',
    companyName: '',
    address: '',
    phone: '',
    businessField: '',
    expectingPhone: false,
    isComplete: false
  };
}

async function handleCustomerTurn({
  conversationKey,
  senderId,
  senderName,
  text,
  source = 'inbox', // 'inbox' | 'comment'
  channel = 'facebook', // 'facebook' | 'simulator'
  postContext = ''
}) {
  return enqueueForConversation(conversationKey, async () => {
    let conv = getOrCreateConversation(conversationKey, {
      senderId,
      senderName,
      channel
    });

    // Mỗi bình luận mới dưới bài viết HOẶC lượt hỏi mua mới sau khi đơn trước đã chốt xong -> tạo dòng mới hoàn toàn, không ghi chồng lên dòng cũ
    const isNewCommentInquiry = source === 'comment';
    const isNewOrderAfterComplete =
      source === 'inbox' &&
      conv.state?.isComplete &&
      !CLOSING_ACK_REGEX.test(String(text || '').trim());

    if (isNewCommentInquiry || isNewOrderAfterComplete) {
      conv = saveConversationUpdate(conversationKey, (c) => {
        c.state = createBlankInquiryState();
      });
    }

    const activeLeadIdBefore = conv.state?.activeLeadId || null;

    const result = await processCustomerInput({
      conv,
      incomingText: text,
      source,
      postContext
    });
    result.updatedState.activeLeadId = activeLeadIdBefore;

    const now = new Date().toISOString();
    const updatedConv = saveConversationUpdate(conversationKey, (c) => {
      if (senderName && (!c.senderName || c.senderName === 'Khách hàng Fanpage')) {
        c.senderName = senderName;
      }

      // Lưu tin khách gửi
      c.messages.push({
        id: `msg_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        role: 'user',
        type: source === 'comment' ? 'comment' : 'inbox',
        text,
        postContext: postContext || undefined,
        timestamp: now
      });

      // Lưu phản hồi của bot
      if (source === 'comment') {
        c.messages.push({
          id: `msg_${Date.now()}_pub_${crypto.randomBytes(2).toString('hex')}`,
          role: 'assistant',
          type: 'comment_reply',
          text: result.publicReply,
          timestamp: now
        });

        if (result.isPurchaseRelatedComment && result.privateReplyForComment) {
          c.messages.push({
            id: `msg_${Date.now()}_priv_${crypto.randomBytes(2).toString('hex')}`,
            role: 'assistant',
            type: 'private_reply',
            text: result.privateReplyForComment,
            timestamp: now
          });
        }
      } else {
        const bubbles = Array.isArray(result.replyMessages) && result.replyMessages.length > 0
          ? result.replyMessages
          : [result.replyToCustomer].filter(Boolean);

        for (const bText of bubbles) {
          c.messages.push({
            id: `msg_${Date.now()}_bot_${crypto.randomBytes(2).toString('hex')}`,
            role: 'assistant',
            type: 'inbox',
            text: bText,
            timestamp: now
          });
        }
      }

      c.state = result.updatedState;
    });

    // Tự động lưu/cập nhật vào Bảng Theo Dõi Khách Hàng theo tháng hiện tại
    const lead = upsertLeadFromConversation(updatedConv);
    let sheetSync = null;
    if (lead) {
      sheetSync = await syncLeadToGoogleSheets(lead, 'upsert');
    }

    return {
      mode: result.mode,
      model: result.model || null,
      source,
      replyMessages: result.replyMessages || [result.replyToCustomer].filter(Boolean),
      replyToCustomer: result.replyToCustomer,
      publicReply: result.publicReply || null,
      privateReplyForComment: result.privateReplyForComment || null,
      isPurchaseRelatedComment: result.isPurchaseRelatedComment,
      conversation: updatedConv,
      lead,
      sheetSync
    };
  });
}

module.exports = {
  handleCustomerTurn
};

