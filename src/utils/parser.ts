import { CategoryConfig, TransactionType } from '../types/finance';
import { THAI_MONTHS_FULL, THAI_MONTHS_SHORT } from './format';

export interface ParsedEntry {
  tempId: string;
  date: string; // YYYY-MM-DD
  title: string;
  amount: number;
  type: TransactionType;
  category: string;
  note?: string;
  rawLine: string;
}

export function normalizeCategoryLearningKey(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Auto-suggest transaction type and category based on learned user rules + customizable keyword rules.
 */
export function inferCategoryAndType(
  title: string,
  hasPlusPrefix: boolean,
  categories: CategoryConfig[],
  learnedCategoryRules?: Record<string, string>
): { type: TransactionType; category: string } {
  const lower = normalizeCategoryLearningKey(title);

  const incomeCategories = categories.filter((c) => c.type === 'income');
  const expenseCategories = categories.filter((c) => c.type === 'expense');
  const defaultIncomeId = incomeCategories[0]?.id ?? 'income';
  const defaultExpenseId =
    expenseCategories.find((c) => c.id === 'food')?.id ??
    expenseCategories[0]?.id ??
    'food';

  // 0. Learned user corrections take highest priority
  if (learnedCategoryRules && lower) {
    const exactCatId = learnedCategoryRules[lower];
    if (exactCatId) {
      const cat = categories.find((c) => c.id === exactCatId);
      if (cat && (!hasPlusPrefix || cat.type === 'income')) {
        return { type: cat.type, category: cat.id };
      }
    }

    // Longest learned phrase substring match
    let bestLearned: { categoryId: string; type: TransactionType; score: number } | null = null;
    for (const [learnedKey, catId] of Object.entries(learnedCategoryRules)) {
      const cleanKey = learnedKey.trim().toLowerCase();
      if (!cleanKey || !lower.includes(cleanKey)) continue;
      const cat = categories.find((c) => c.id === catId);
      if (!cat) continue;
      if (hasPlusPrefix && cat.type !== 'income') continue;
      if (!bestLearned || cleanKey.length > bestLearned.score) {
        bestLearned = { categoryId: cat.id, type: cat.type, score: cleanKey.length };
      }
    }
    if (bestLearned) {
      return { type: bestLearned.type, category: bestLearned.categoryId };
    }
  }

  if (hasPlusPrefix) {
    return { type: 'income', category: defaultIncomeId };
  }

  // Guard against outgoing/expense phrases containing income-like substrings
  // e.g., "คืนเงินเพื่อน 500", "ให้ค่าขนมหลาน 200", "โอนให้แม่ 3000", "จ่ายคืน..."
  const isExplicitOutgoing =
    /^(คืนเงิน|ให้ค่า|ให้เงิน|โอนให้|โอนคืน|จ่ายคืน|จ่ายค่า|จ่าย|ชำระ|ซื้อ|เติม|ฝากให้)/.test(
      lower.trim()
    );

  // Check income keywords only when not an explicit outgoing/expense phrase
  if (!isExplicitOutgoing) {
    for (const cat of incomeCategories) {
      if (cat.keywords.some((kw) => kw.trim() && lower.includes(kw.trim().toLowerCase()))) {
        return { type: 'income', category: cat.id };
      }
    }
  }

  // Check expense categories in order; prefer longest keyword match for accuracy
  let bestMatch: { categoryId: string; score: number } | null = null;
  for (const cat of expenseCategories) {
    for (const kw of cat.keywords) {
      const cleanKw = kw.trim().toLowerCase();
      if (cleanKw && lower.includes(cleanKw)) {
        if (!bestMatch || cleanKw.length > bestMatch.score) {
          bestMatch = { categoryId: cat.id, score: cleanKw.length };
        }
      }
    }
  }

  if (bestMatch) {
    return { type: 'expense', category: bestMatch.categoryId };
  }

  // Fallback to 'lifestyle' if exists, else first expense category
  const fallback =
    expenseCategories.find((c) => c.id === 'lifestyle')?.id ?? defaultExpenseId;
  return { type: 'expense', category: fallback };
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1900 || year > 2200 || month < 1 || month > 12) return false;
  const maxDay = new Date(year, month, 0).getDate();
  return day >= 1 && day <= maxDay;
}

function resolveFlexibleYear(rawYearStr: string): number | null {
  const rawY = parseInt(rawYearStr, 10);
  if (isNaN(rawY)) return null;
  // Reject malformed 3-digit or nonsensical years like 256 or 1200
  if (rawY >= 100 && rawY < 1900) return null;
  if (rawY > 2400) return rawY - 543;
  if (rawY >= 1900) return rawY;
  if (rawY >= 50) return 2500 + rawY - 543; // e.g. 69 -> 2569 -> 2026
  return 2000 + rawY;
}

/**
 * Parse a Thai or numeric date header into YYYY-MM-DD using baseYearMonth as context.
 * Examples: "1 พ.ย.", "15 พ.ย. 69", "15 พฤศจิกายน 2569", "วันที่ 15 พ.ย. พ.ศ. 2569", "12/11", "2026-11-12"
 */
export function parseFlexibleThaiDate(
  token: string,
  baseYearMonth: string
): string | null {
  const clean = token.trim().replace(/^วันที่\s*/i, '');
  if (!clean) return null;

  const [baseYearStr, baseMonthStr] = baseYearMonth.split('-');
  const baseYear = parseInt(baseYearStr, 10);
  const baseMonth = parseInt(baseMonthStr, 10);

  // 1. ISO YYYY-MM-DD
  const isoMatch = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  // 2. DD/MM or DD/MM/YYYY or DD/MM/YY (supports Buddhist Era years >= 2500 or >= 50)
  const slashMatch = clean.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
  if (slashMatch) {
    const d = parseInt(slashMatch[1], 10);
    const m = parseInt(slashMatch[2], 10);
    let y = baseYear;
    if (slashMatch[3]) {
      const resolved = resolveFlexibleYear(slashMatch[3]);
      if (resolved === null) return null;
      y = resolved;
    }
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  // 3. Thai month text: "1 พ.ย.", "15 พฤศจิกายน 69", "15 พ.ย. พ.ศ. 2569"
  const thaiMonthRegex =
    /^(\d{1,2})\s+([ก-๙.]+)(?:\s+(?:พ\.?\s*ศ\.?\s*)?(\d{2,4}))?$/;
  const thaiMatch = clean.match(thaiMonthRegex);
  if (thaiMatch) {
    const d = parseInt(thaiMatch[1], 10);
    const mToken = thaiMatch[2].trim();
    const mTokenClean = mToken.replace(/\./g, '');
    let mIdx = THAI_MONTHS_SHORT.findIndex(
      (m) => m === mToken || m.replace(/\./g, '') === mTokenClean
    );
    if (mIdx === -1 && mTokenClean.length >= 2) {
      mIdx = THAI_MONTHS_FULL.findIndex((m) => m === mTokenClean || m.startsWith(mTokenClean));
    }
    if (mIdx !== -1) {
      let y = baseYear;
      if (thaiMatch[3]) {
        const resolved = resolveFlexibleYear(thaiMatch[3]);
        if (resolved === null) return null;
        y = resolved;
      }
      if (isValidCalendarDate(y, mIdx + 1, d)) {
        return `${y}-${String(mIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
    return null;
  }

  // 4. Bare day number (1-31) when inside a date column
  const dayOnly = clean.match(/^(\d{1,2})$/);
  if (dayOnly) {
    const d = parseInt(dayOnly[1], 10);
    if (isValidCalendarDate(baseYear, baseMonth, d)) {
      return `${baseYearStr}-${baseMonthStr}-${String(d).padStart(2, '0')}`;
    }
  }

  return null;
}

/**
 * Parse a single shorthand item such as:
 * "นม 49"
 * "เงินเดือน +25000"
 * "กาแฟ 65 (ลาเต้เย็น)"
 * "+3500 โอนเข้า"
 */
export function parseSingleShorthand(
  rawText: string,
  defaultDate: string,
  categories: CategoryConfig[],
  forcedCategoryId?: string,
  learnedCategoryRules?: Record<string, string>
): ParsedEntry | null {
  let line = rawText.trim();
  if (!line) return null;

  // Strip bullet points
  line = line.replace(/^[-•*]\s*/, '').trim();
  if (!line) return null;

  // Extract inline note in parentheses or after #
  let note: string | undefined;
  const parenMatch = line.match(/\(([^)]+)\)\s*$/);
  if (parenMatch) {
    note = parenMatch[1].trim();
    line = line.slice(0, parenMatch.index).trim();
  } else {
    const hashIdx = line.indexOf('#');
    if (hashIdx > 0) {
      note = line.slice(hashIdx + 1).trim();
      line = line.slice(0, hashIdx).trim();
    }
  }

  // Check optional leading date token:
  // e.g. "12/11 นม 49", "2026-11-12 นม 49", "15 พ.ย. นม 49", "15 พฤศจิกายน 2569 นม 49"
  let entryDate = defaultDate;
  const leadingDateMatch = line.match(
    /^((?:วันที่\s*)?(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d{1,2}\s+[ก-๙.]+(?:\s+(?:พ\.?\s*ศ\.?\s*)?\d{2,4})?))\s+(.+)$/
  );
  if (leadingDateMatch) {
    const parsedDate = parseFlexibleThaiDate(leadingDateMatch[1], defaultDate.slice(0, 7));
    if (parsedDate) {
      entryDate = parsedDate;
      line = leadingDateMatch[2].trim();
    }
  }

  // Remove Thai currency suffixes
  const cleanedLine = line.replace(/(?:บาท|฿)\s*$/g, '').trim();

  // Pattern A: Title followed by amount at end ("นม 49", "เงินเดือน +25,000", "รถไปกลับมอ 70")
  const endAmountMatch = cleanedLine.match(/^(.+?)\s*([+-])?\s*฿?(\d[\d,]*(?:\.\d{1,2})?)$/);
  // Pattern B: Amount at start followed by title ("+25000 เงินเดือน", "49 นม")
  const startAmountMatch = cleanedLine.match(/^([+-])?\s*฿?(\d[\d,]*(?:\.\d{1,2})?)\s+(.+)$/);

  let title = '';
  let amount = 0;
  let hasPlus = false;

  if (endAmountMatch) {
    title = endAmountMatch[1].trim().replace(/[:=-]+$/, '').trim();
    hasPlus = endAmountMatch[2] === '+';
    amount = parseFloat(endAmountMatch[3].replace(/,/g, ''));
  } else if (startAmountMatch) {
    hasPlus = startAmountMatch[1] === '+';
    amount = parseFloat(startAmountMatch[2].replace(/,/g, ''));
    title = startAmountMatch[3].trim();
  } else {
    return null;
  }

  if (!title || isNaN(amount) || amount <= 0) {
    return null;
  }

  let type: TransactionType;
  let category: string;

  if (forcedCategoryId) {
    const cat = categories.find((c) => c.id === forcedCategoryId);
    type = cat?.type ?? (hasPlus ? 'income' : 'expense');
    category = cat?.id ?? forcedCategoryId;
  } else {
    const inferred = inferCategoryAndType(title, hasPlus, categories, learnedCategoryRules);
    type = inferred.type;
    category = inferred.category;
  }

  return {
    tempId: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    date: entryDate,
    title,
    amount,
    type,
    category,
    note,
    rawLine: rawText.trim(),
  };
}

/**
 * Parse multi-line note-style shorthand entries.
 * Supports date header lines like "15 พ.ย." applying to subsequent lines.
 */
export function parseShorthandMultiline(
  input: string,
  defaultDate: string,
  categories: CategoryConfig[],
  learnedCategoryRules?: Record<string, string>
): ParsedEntry[] {
  const lines = input.split(/\r?\n/);
  const results: ParsedEntry[] = [];
  let activeDate = defaultDate;
  const baseYearMonth = defaultDate.slice(0, 7);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Check if the entire line is a pure date header
    // e.g. "15 พ.ย.", "15/11", "15 พฤศจิกายน 2569", "วันที่ 15 พ.ย. พ.ศ. 2569"
    // Guard against bare numbers like "50" by requiring Thai text, slash, or dash
    if (/[ก-๙/-]/.test(trimmed)) {
      const maybeDate = parseFlexibleThaiDate(trimmed, baseYearMonth);
      if (maybeDate) {
        activeDate = maybeDate;
        continue;
      }
    }

    const parsed = parseSingleShorthand(trimmed, activeDate, categories, undefined, learnedCategoryRules);
    if (parsed) {
      results.push(parsed);
    }
  }

  return results;
}

/**
 * Split a single cell containing multiple items like:
 * "นม 49, กาแฟ 20" or "นม 49 / กาแฟ 20" or "นม 49 กาแฟ 20"
 * Preserves date slashes like "15/11 นม 49" without breaking dates apart.
 */
function splitCellItems(cellText: string): string[] {
  const trimmed = cellText.trim();
  if (!trimmed || trimmed === '-' || trimmed === '0') return [];

  // Split on comma, semicolon, newline, OR slash surrounded by whitespace (" / ")
  // so dates like "15/11" or "15/11/2569" stay intact
  if (/[,;\n]|\s+\/\s+/.test(trimmed)) {
    return trimmed
      .split(/(?:\s*[,;\n]+\s*|\s+\/\s+)/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  // Otherwise split space-separated pairs like "นม 49 กาแฟ 20"
  const pairs = trimmed.match(/[^\d\s][^\d]*?\s*[+-]?\d[\d,]*(?:\.\d{1,2})?/g);
  if (pairs && pairs.length > 1) {
    return pairs.map((p) => p.trim());
  }

  return [trimmed];
}

/**
 * Parse pasted Apple Notes / Excel TSV (both multi-column daily matrix and free-text notes).
 */
export function parseBulkNotesOrTSV(
  rawInput: string,
  baseYearMonth: string,
  categories: CategoryConfig[]
): ParsedEntry[] {
  const lines = rawInput
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) return [];

  // Detect tab-separated or pipe-separated matrix table
  const hasTabs = lines.some((l) => l.includes('\t'));
  const hasPipes = !hasTabs && lines.some((l) => l.includes('|'));
  const delimiter = hasTabs ? '\t' : hasPipes ? '|' : null;

  if (delimiter) {
    const rows = lines.map((l) =>
      l
        .split(delimiter)
        .map((cell) => cell.trim())
        .filter((_, idx, arr) => {
          // Strip outer empty cells from Markdown pipes "| a | b |"
          if (delimiter === '|' && (idx === 0 || idx === arr.length - 1) && arr[idx] === '') {
            return false;
          }
          return true;
        })
    );

    // Match header columns to category IDs
    const headerRow = rows[0];
    const colCategoryMap = new Map<number, string>();
    let dateColIdx = 0;
    let isMatrixHeader = false;

    headerRow.forEach((cell, idx) => {
      const lower = cell.toLowerCase();
      if (lower.includes('วันที่') || lower === 'วัน' || lower === 'date') {
        dateColIdx = idx;
        isMatrixHeader = true;
        return;
      }
      const matchedCat = categories.find(
        (c) =>
          lower.includes(c.name.toLowerCase()) ||
          lower === c.id.toLowerCase()
      );
      if (matchedCat) {
        colCategoryMap.set(idx, matchedCat.id);
        isMatrixHeader = true;
      }
    });

    // If no explicit header found, check if columns look like [date, food, essentials, lifestyle, income?]
    const startRowIdx = isMatrixHeader ? 1 : 0;
    if (!isMatrixHeader && rows[0].length >= 3) {
      const firstCellDate = parseFlexibleThaiDate(rows[0][0], baseYearMonth);
      if (firstCellDate) {
        const orderedCats = [
          categories.find((c) => c.id === 'food')?.id ?? categories[0]?.id,
          categories.find((c) => c.id === 'essentials')?.id ?? categories[1]?.id,
          categories.find((c) => c.id === 'lifestyle')?.id ?? categories[2]?.id,
          categories.find((c) => c.id === 'income')?.id ?? categories[3]?.id,
        ];
        orderedCats.forEach((catId, i) => {
          if (catId && i + 1 < rows[0].length) {
            colCategoryMap.set(i + 1, catId);
          }
        });
      }
    }

    if (colCategoryMap.size > 0) {
      const results: ParsedEntry[] = [];
      let currentDate = `${baseYearMonth}-01`;

      for (let r = startRowIdx; r < rows.length; r++) {
        const cols = rows[r];
        // Skip markdown divider rows like |---|---|
        if (cols.every((c) => /^[-:\s]+$/.test(c))) continue;
        // Skip total rows
        const firstColLower = (cols[dateColIdx] ?? '').toLowerCase();
        if (firstColLower.includes('รวม') || firstColLower.includes('total')) continue;

        const parsedDate = parseFlexibleThaiDate(cols[dateColIdx] ?? '', baseYearMonth);
        if (parsedDate) {
          currentDate = parsedDate;
        }

        colCategoryMap.forEach((catId, colIdx) => {
          const cellVal = cols[colIdx];
          if (!cellVal) return;

          const items = splitCellItems(cellVal);
          for (const itemStr of items) {
            // If cell is just a number (e.g. "120"), label it by category name
            const pureNum = itemStr.match(/^([+-])?฿?(\d[\d,]*(?:\.\d{1,2})?)$/);
            if (pureNum) {
              const amount = parseFloat(pureNum[2].replace(/,/g, ''));
              if (amount > 0) {
                const cat = categories.find((c) => c.id === catId);
                results.push({
                  tempId: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                  date: currentDate,
                  title: cat?.name ?? 'รายการ',
                  amount,
                  type: cat?.type ?? 'expense',
                  category: catId,
                  rawLine: itemStr,
                });
              }
              continue;
            }

            const parsed = parseSingleShorthand(itemStr, currentDate, categories, catId);
            if (parsed) {
              results.push(parsed);
            }
          }
        });
      }

      if (results.length > 0) {
        return results;
      }
    }
  }

  // Fallback: free-text Apple Notes format
  return parseShorthandMultiline(rawInput, `${baseYearMonth}-01`, categories);
}
