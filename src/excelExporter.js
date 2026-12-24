const ExcelJS = require('exceljs');
const { getSettings } = require('./config');
const { getAllLeadsGrouped } = require('./store');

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

const COLUMN_WIDTHS = [6, 13, 18, 28, 18, 15, 16, 26, 12, 42, 22];

function sanitizeExcelSheetName(sheetName) {
  // Excel không cho phép dấu / \ ? * [ ] : trong tên tab sheet
  return String(sheetName || 'Sheet1')
    .replace(/[\\/?*[\]:]/g, '-')
    .slice(0, 31);
}

async function generateWorkbookBuffer(onlyMonth = null) {
  const settings = getSettings();
  const grouped = getAllLeadsGrouped();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Chatbot Fanpage Phụ Tùng Máy';
  workbook.created = new Date();

  const targetSheets = onlyMonth && grouped.bySheet[onlyMonth]
    ? [onlyMonth]
    : grouped.sheets;

  const borderStyle = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } }
  };

  for (const monthName of targetSheets) {
    const excelTabName = sanitizeExcelSheetName(monthName);
    const ws = workbook.addWorksheet(excelTabName, {
      views: [{ state: 'frozen', ySplit: 2 }]
    });

    COLUMN_WIDTHS.forEach((width, idx) => {
      ws.getColumn(idx + 1).width = width;
    });

    // Dòng 1: BẢNG THEO DÕI KHÁCH HÀNG FANPAGE Á CHÂU (Gộp A1:K1, nền xanh Cyan #00FFFF như mẫu)
    ws.mergeCells('A1:K1');
    const titleCell = ws.getCell('A1');
    titleCell.value = settings.sheetTitle || 'BẢNG THEO DÕI KHÁCH HÀNG FANPAGE Á CHÂU';
    titleCell.font = { name: 'Times New Roman', size: 13, bold: true, color: { argb: 'FF000000' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
    titleCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF00FFFF' }
    };
    ws.getRow(1).height = 26;
    for (let col = 1; col <= 11; col++) {
      ws.getRow(1).getCell(col).border = borderStyle;
    }

    // Dòng 2: Tiêu đề 11 cột chuẩn theo mẫu
    const headerRow = ws.getRow(2);
    HEADERS.forEach((h, idx) => {
      const cell = headerRow.getCell(idx + 1);
      cell.value = h;
      cell.font = { name: 'Times New Roman', size: 11, bold: true };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = borderStyle;
    });
    headerRow.height = 34;

    // Cột F (SĐT) định dạng văn bản '@' để giữ nguyên số 0 ở đầu
    ws.getColumn(6).numFmt = '@';

    const rows = grouped.bySheet[monthName] || [];
    rows.forEach((lead, index) => {
      const r = ws.addRow([
        index + 1,
        lead.contactDate || '',
        lead.customerName || '',
        lead.companyName || '',
        lead.address || '',
        lead.phone ? String(lead.phone) : '',
        lead.businessField || '',
        lead.demand || '',
        lead.consultant || '',
        lead.consultReport || '',
        lead.status || ''
      ]);

      r.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        if (colNumber <= 11) {
          cell.font = { name: 'Times New Roman', size: 11 };
          cell.border = borderStyle;
          cell.alignment = {
            vertical: 'middle',
            horizontal: colNumber === 1 || colNumber === 2 ? 'center' : 'left',
            wrapText: true
          };
          if (colNumber === 6) {
            cell.numFmt = '@';
          }
        }
      });
    });
  }

  return workbook.xlsx.writeBuffer();
}

module.exports = {
  HEADERS,
  generateWorkbookBuffer
};
