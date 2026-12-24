const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { analyzePhoneInText } = require('../src/phoneUtils');
const { handleCustomerTurn } = require('../src/chatController');
const { generateWorkbookBuffer } = require('../src/excelExporter');
const { DATA_DIR } = require('../src/config');

async function runVerification() {
  console.log('1. Kiểm tra bộ nhận diện số điện thoại...');
  // Không nhầm model máy / số lượng phụ tùng với SĐT
  assert.strictEqual(analyzePhoneInText('2 Dải xích PC300-6 HLD 48 mắt').status, 'NONE');
  assert.strictEqual(analyzePhoneInText('BU LÔNG XÍCH M20X57 số lượng 380').status, 'NONE');
  // SĐT thiếu số (9 số)
  assert.strictEqual(analyzePhoneInText('091234567', true).status, 'INVALID_LENGTH');
  // SĐT thừa số (11 số đầu 09)
  assert.strictEqual(analyzePhoneInText('09123456789', true).status, 'INVALID_LENGTH');
  // SĐT hợp lệ có dấu cách như mẫu Google Sheet
  assert.strictEqual(analyzePhoneInText('091 4986772', true).status, 'VALID');

  console.log('2. Kiểm tra luồng Bình luận dưới bài viết Fanpage...');
  const cmtOut = await handleCustomerTurn({
    conversationKey: 'verify_cmt_1',
    senderId: 'verify_cmt_1',
    senderName: 'Anh Kiểm Thử',
    text: 'xin giá mâm quay toa SK350-8',
    source: 'comment',
    channel: 'simulator'
  });
  assert.strictEqual(
    cmtOut.publicReply,
    'Dạ, anh @Kiểm Thử kiểm tra phần tin nhắn chờ giúp em nhé ạ.'
  );
  assert.ok(cmtOut.privateReplyForComment.length > 10, 'Phải có tin nhắn riêng gửi vào Inbox');

  console.log('3. Kiểm tra luồng hỏi giá khi chưa cho SĐT...');
  const priceOut = await handleCustomerTurn({
    conversationKey: 'verify_inbox_1',
    senderId: 'verify_inbox_1',
    senderName: 'Duy Khương',
    text: 'báo giá cho anh dải xích PC300-6',
    source: 'inbox',
    channel: 'simulator'
  });
  assert.ok(priceOut.replyToCustomer.includes('0965 379 791'));

  console.log('4. Kiểm tra xuất file Excel (.xlsx) theo tháng...');
  const xlsxBuf = await generateWorkbookBuffer();
  assert.ok(xlsxBuf.byteLength > 2000, 'File Excel xuất ra phải hợp lệ');

  // Dọn dữ liệu kiểm thử tạm để bảng của người dùng sạch sẽ khi mở lần đầu
  const dbPath = path.join(DATA_DIR, 'db.json');
  if (fs.existsSync(dbPath)) {
    fs.unlinkSync(dbPath);
  }

  console.log('TẤT CẢ KIỂM THỬ ĐỀU ĐẠT 100%!');
}

runVerification().catch((err) => {
  console.error('Kiểm thử thất bại:', err);
  process.exit(1);
});

