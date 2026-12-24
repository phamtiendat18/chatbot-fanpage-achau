/**
 * Phân tích & kiểm tra số điện thoại Việt Nam trong tin nhắn khách hàng.
 * Phân biệt chính xác SĐT với mã phụ tùng / model máy (VD: PC300-6, SK350-8, M20X57, 380 bu lông).
 */

const HOTLINE_DIGITS = '0965379791';

function normalizeDigits(raw) {
  let cleaned = String(raw || '').replace(/[^\d+]/g, '');
  if (cleaned.startsWith('+84')) {
    cleaned = '0' + cleaned.slice(3);
  } else if (cleaned.startsWith('84') && cleaned.length >= 10) {
    cleaned = '0' + cleaned.slice(2);
  }
  return cleaned.replace(/\D/g, '');
}

function validateNormalizedDigits(digits) {
  if (!digits) return { status: 'NONE' };

  // Đầu số di động chuẩn Việt Nam: 03, 05, 07, 08, 09 -> đúng 10 chữ số
  if (/^0[35789]/.test(digits)) {
    if (digits.length === 10) {
      return { status: 'VALID', digits, reason: 'Số di động 10 chữ số hợp lệ' };
    }
    if (digits.length < 10) {
      return {
        status: 'INVALID_LENGTH',
        issue: 'SHORT',
        digits,
        digitCount: digits.length,
        expected: 10,
        reason: `Số điện thoại di động đang có ${digits.length} chữ số (thiếu ${10 - digits.length} chữ số so với chuẩn 10 số)`
      };
    }
    return {
      status: 'INVALID_LENGTH',
      issue: 'LONG',
      digits,
      digitCount: digits.length,
      expected: 10,
      reason: `Số điện thoại di động đang có ${digits.length} chữ số (thừa ${digits.length - 10} chữ số so với chuẩn 10 số)`
    };
  }

  // Đầu số máy bàn cố định Việt Nam: 02 -> đúng 11 chữ số
  if (/^02/.test(digits)) {
    if (digits.length === 11) {
      return { status: 'VALID', digits, reason: 'Số cố định 11 chữ số hợp lệ' };
    }
    if (digits.length < 11) {
      return {
        status: 'INVALID_LENGTH',
        issue: 'SHORT',
        digits,
        digitCount: digits.length,
        expected: 11,
        reason: `Số máy bàn cố định đang có ${digits.length} chữ số (thiếu so với chuẩn 11 số)`
      };
    }
    return {
      status: 'INVALID_LENGTH',
      issue: 'LONG',
      digits,
      digitCount: digits.length,
      expected: 11,
      reason: `Số máy bàn cố định đang có ${digits.length} chữ số (thừa so với chuẩn 11 số)`
    };
  }

  // Đầu số cũ 11 số (012x, 016x, 018x, 019x) hoặc đầu 0 lạ / thiếu số 0 ở đầu
  return {
    status: 'INVALID_LENGTH',
    issue: digits.length < 10 ? 'SHORT' : 'FORMAT',
    digits,
    digitCount: digits.length,
    expected: 10,
    reason: `Dãy số ${digits} (${digits.length} chữ số) chưa đúng chuẩn số điện thoại 10 số hiện hành`
  };
}

/**
 * Quét tin nhắn khách hàng để phát hiện SĐT hợp lệ hoặc SĐT bị thiếu/thừa chữ số.
 * @param {string} text Nội dung tin nhắn khách gửi
 * @param {boolean} expectingPhone Bot vừa hỏi xin SĐT ở lượt trước hay không
 */
function analyzePhoneInText(text, expectingPhone = false) {
  if (!text || typeof text !== 'string') {
    return { status: 'NONE', raw: '', digits: '' };
  }

  // 1. Tìm các cụm bắt đầu bằng +84, 84 hoặc 0[2357891] không dính liền chữ cái (tránh mã phụ tùng kiểu PC300-6, M20X57)
  const phoneRegex = /(?<![A-Za-z0-9])(?:\+?84|0)[1-9](?:[\s.\-]?\d){5,12}(?![A-Za-z0-9])/g;
  const matches = [];
  let match;
  while ((match = phoneRegex.exec(text)) !== null) {
    const raw = match[0].trim();
    const digits = normalizeDigits(raw);
    if (digits === HOTLINE_DIGITS) continue; // Bỏ qua nếu khách nhắc lại số hotline của shop
    if (digits.length >= 7 && digits.length <= 13) {
      matches.push({ raw, digits });
    }
  }

  if (matches.length > 0) {
    // Ưu tiên số hợp lệ nếu có, nếu không trả về số lỗi độ dài đầu tiên
    for (const item of matches) {
      const check = validateNormalizedDigits(item.digits);
      if (check.status === 'VALID') {
        return { ...check, raw: item.raw.replace(/\s+/g, ' ') };
      }
    }
    const first = matches[0];
    const check = validateNormalizedDigits(first.digits);
    return { ...check, raw: first.raw.replace(/\s+/g, ' ') };
  }

  // 2. Nếu bot đang hỏi xin SĐT hoặc tin nhắn có từ khóa "số/sđt/sdt/alo/gọi" đi kèm dãy 7-13 số (VD khách quên gõ số 0 đầu: "912345678")
  const hasPhoneKeyword = /(?<![\p{L}\p{N}])(sdt|sđt|so|số|dt|đt|alo|goi|gọi|lh|liên hệ|lien he)(?![\p{L}\p{N}])/iu.test(text);
  if (expectingPhone || hasPhoneKeyword) {
    const looseRegex = /(?<![A-Za-z0-9\-])\d(?:[\s.\-]?\d){6,12}(?![A-Za-z0-9\-])/g;
    let looseMatch;
    while ((looseMatch = looseRegex.exec(text)) !== null) {
      const raw = looseMatch[0].trim();
      const onlyDigits = raw.replace(/\D/g, '');
      if (onlyDigits === HOTLINE_DIGITS) continue;
      if (onlyDigits.length >= 7 && onlyDigits.length <= 13) {
        const check = validateNormalizedDigits(onlyDigits);
        return { ...check, raw };
      }
    }
  }

  return { status: 'NONE', raw: '', digits: '' };
}

module.exports = {
  normalizeDigits,
  validateNormalizedDigits,
  analyzePhoneInText
};
