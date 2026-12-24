/**
 * MÃ KẾT NỐI TỰ ĐỘNG GOOGLE SHEETS CHO CHATBOT FANPAGE Á CHÂU
 * -----------------------------------------------------------
 * Cách cài đặt vào file Google Sheet của bạn (chỉ mất 1 phút):
 * 1. Mở file Google Sheet của bạn -> trên thanh menu chọn: Tiện ích mở rộng (Extensions) -> Apps Script.
 * 2. Xóa đoạn mã mặc định trong đó, dán toàn bộ đoạn mã dưới đây vào và bấm Lưu (biểu tượng đĩa mềm).
 * 3. Bấm nút "Triển khai" (Deploy) ở góc phải trên -> "Tùy chọn triển khai mới" (New deployment).
 * 4. Ở mục Chọn loại ( biểu tượng bánh răng ), chọn "Ứng dụng web" (Web app):
 *    - Thực thi dưới dạng (Execute as): Tôi (Me)
 *    - Ai có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 * 5. Bấm "Triển khai" (Deploy), cấp quyền truy cập, sau đó Copy đường dẫn "URL ứng dụng web" (Web app URL)
 *    dán vào mục "Google Sheets Webhook URL" trong Cài đặt của Trang Quản Lý Chatbot.
 */

const HEADERS = [
  'STT',
  'NGÀY LH',
  'TÊN KH',
  'TÊN CÔNG TY',
  'ĐỊA CHỈ',
  'SĐT',
  'LĨNH VỰC KH',
  'NHU CẦU KH',
  'TV viên',
  'BÁO CÁO TÌNH TRẠNG SAU TƯ VẤN (GHI RÕ NGÀY GỌI LẦN 1 - 2)',
  'TÌNH TRẠNG'
];

function getOrCreateMonthSheet(ss, sheetName, sheetTitle) {
  let sheet = ss.getSheetByName(sheetName);
  if (sheet) return sheet;

  sheet = ss.insertSheet(sheetName);

  // Dòng 1: Tiêu đề gộp A1:K1 nền xanh Cyan #00FFFF đúng mẫu Fanpage Á Châu
  sheet.getRange('A1:K1').merge();
  const titleCell = sheet.getRange('A1');
  titleCell.setValue(sheetTitle || 'BẢNG THEO DÕI KHÁCH HÀNG FANPAGE Á CHÂU');
  titleCell.setBackground('#00ffff');
  titleCell.setFontFamily('Times New Roman');
  titleCell.setFontSize(13);
  titleCell.setFontWeight('bold');
  titleCell.setHorizontalAlignment('center');
  titleCell.setVerticalAlignment('middle');
  sheet.setRowHeight(1, 32);

  // Dòng 2: 11 cột tiêu đề
  const headerRange = sheet.getRange(2, 1, 1, HEADERS.length);
  headerRange.setValues([HEADERS]);
  headerRange.setFontFamily('Times New Roman');
  headerRange.setFontSize(11);
  headerRange.setFontWeight('bold');
  headerRange.setHorizontalAlignment('center');
  headerRange.setVerticalAlignment('middle');
  headerRange.setWrap(true);
  sheet.setRowHeight(2, 42);

  // Kẻ khung dòng 1 & 2 và cố định 2 dòng đầu
  sheet.getRange(1, 1, 2, HEADERS.length).setBorder(true, true, true, true, true, true);
  sheet.setFrozenRows(2);

  // Định dạng cột F (SĐT) là văn bản thuần để không mất số 0 ở đầu
  sheet.getRange('F3:F1000').setNumberFormat('@');

  // Độ rộng cột dễ nhìn như mẫu
  const widths = [50, 95, 140, 220, 140, 115, 125, 210, 90, 320, 170];
  widths.forEach((w, idx) => sheet.setColumnWidth(idx + 1, w));

  return sheet;
}

function renumberStt(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 3) return;
  const count = lastRow - 2;
  const nums = [];
  for (let i = 1; i <= count; i++) {
    nums.push([i]);
  }
  sheet.getRange(3, 1, count, 1).setValues(nums);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const payload = JSON.parse(e.postData.contents);
    const action = payload.action || 'upsert';
    const lead = payload.lead;
    const sheetTitle = payload.sheetTitle || 'BẢNG THEO DÕI KHÁCH HÀNG FANPAGE Á CHÂU';

    if (!lead || !lead.monthSheet) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Missing lead or monthSheet' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = getOrCreateMonthSheet(ss, lead.monthSheet, sheetTitle);
    const lastRow = sheet.getLastRow();

    // Tìm dòng hiện có của khách dựa trên mã lead.id lưu ẩn trong Note của cột A (giữ bảng 11 cột sạch 100%)
    let targetRow = -1;
    if (lastRow >= 3) {
      const notes = sheet.getRange(3, 1, lastRow - 2, 1).getNotes();
      for (let i = 0; i < notes.length; i++) {
        if (notes[i][0] === lead.id) {
          targetRow = i + 3;
          break;
        }
      }
    }

    if (action === 'delete') {
      if (targetRow !== -1) {
        sheet.deleteRow(targetRow);
        renumberStt(sheet);
      }
      return ContentService.createTextOutput(JSON.stringify({ ok: true, deletedRow: targetRow }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (targetRow === -1) {
      targetRow = Math.max(lastRow + 1, 3);
    }

    const stt = targetRow - 2;
    // Nếu nhân viên tư vấn đã điền trực tiếp TV viên / Báo cáo / Tình trạng trên Google Sheet thì không ghi đè bằng chuỗi rỗng
    let existingValues = ['', '', '', '', '', '', '', '', '', '', ''];
    if (targetRow <= lastRow) {
      existingValues = sheet.getRange(targetRow, 1, 1, 11).getDisplayValues()[0];
    }

    const companyVal =
      existingValues[3] && (!lead.companyName || lead.companyName === 'Chưa xác định')
        ? existingValues[3]
        : (lead.companyName || existingValues[3] || '');

    const rowValues = [
      stt,
      lead.contactDate || existingValues[1] || '',
      lead.customerName || existingValues[2] || '',
      companyVal,
      lead.address || existingValues[4] || '',
      lead.phone ? String(lead.phone) : (existingValues[5] || ''),
      lead.businessField || existingValues[6] || '',
      lead.demand || existingValues[7] || '',
      lead.consultant || existingValues[8] || '',
      lead.consultReport || existingValues[9] || '',
      lead.status || existingValues[10] || ''
    ];

    sheet.getRange(targetRow, 6).setNumberFormat('@');
    const rowRange = sheet.getRange(targetRow, 1, 1, 11);
    rowRange.setValues([rowValues]);
    rowRange.setFontFamily('Times New Roman');
    rowRange.setFontSize(11);
    rowRange.setWrap(true);
    rowRange.setVerticalAlignment('middle');
    rowRange.setBorder(true, true, true, true, true, true);
    sheet.getRange(targetRow, 1).setHorizontalAlignment('center');
    sheet.getRange(targetRow, 2).setHorizontalAlignment('center');
    sheet.getRange(targetRow, 1).setNote(lead.id);

    return ContentService.createTextOutput(JSON.stringify({ ok: true, row: targetRow, sheet: lead.monthSheet }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}
