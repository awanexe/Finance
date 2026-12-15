/**
 * BASE MODEL V6 - YTD ANNUAL (Jan → Selected Month)
 * File: Code.gs
 * Annual page uses YTD accumulation identical to Laporan logic, scoped Jan→M.
 */

const SS = SpreadsheetApp.getActiveSpreadsheet();
const SHEET_NAME = "Input Data";

function normalizeCategoryKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function normalizePercentValue(value) {
  const numeric = parseFloat(value);
  if (isNaN(numeric)) return 0;
  if (numeric <= 1 && numeric >= -1) return numeric * 100;
  return numeric;
}

function parseDateValue(value) {
  if (value instanceof Date) return value;
  const text = String(value || "").trim();
  if (!text) return null;

  const parsed = new Date(text);
  if (!isNaN(parsed.getTime())) return parsed;

  const parts = text.match(/^(\d{1,4})[\/\-](\d{1,2})[\/\-](\d{1,4})$/);
  if (parts) {
    const first = parts[1];
    const middle = parts[2];
    const last = parts[3];
    if (first.length === 4) {
      return new Date(Number(first), Number(middle) - 1, Number(last));
    }
    if (last.length === 4) {
      return new Date(Number(last), Number(middle) - 1, Number(first));
    }
  }

  return null;
}

function parseCurrencyValue(value) {
  if (typeof value === "number") return value;
  const text = String(value || "").trim();
  if (!text) return 0;

  const normalized = text.replace(/[^\d-]/g, "");
  const numeric = parseFloat(normalized);
  return isNaN(numeric) ? 0 : numeric;
}

function normalizeTransactionType(value) {
  const normalized = String(value || "").trim().toUpperCase();
  if (['INCOME', 'MASUK', 'PENDAPATAN', 'REVENUE', 'PENGHASILAN'].includes(normalized)) return 'INCOME';
  if (['EXPENSE', 'KELUAR', 'PENGELUARAN', 'BELANJA', 'BIAYA'].includes(normalized)) return 'EXPENSE';
  // Internal transfer types — do not affect income/expense statistics
  if (normalized === 'IN') return 'IN';   // Deducts from main balance (internal outflow)
  if (normalized === 'OUT') return 'OUT'; // Adds to main balance (internal inflow)
  return normalized || 'EXPENSE';
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function jsonSuccess(data) {
  return jsonResponse({ status: 'success', data: data });
}

function jsonError(message, extra) {
  var body = { status: 'error', message: String(message || 'Terjadi kesalahan pada server.') };
  if (extra && typeof extra === 'object') {
    Object.keys(extra).forEach(function (k) {
      if (k !== 'status' && k !== 'message') body[k] = extra[k];
    });
  }
  return jsonResponse(body);
}

function dispatchAction(action, payload) {
  var data = payload || {};
  switch (action) {
    case 'health':
      return { ok: true, service: 'Finance 2027 GAS API', timestamp: new Date().toISOString() };
    case 'getDashboardData':
      return getDashboardData(data.month, data.year);
    case 'addBulkTransactions':
      return addBulkTransactions(data.transactions);
    case 'addQuickTransaction':
      return addQuickTransaction(data.value);
    case 'updateTransaction':
      return updateTransaction(data.row, data.date, data.type, data.desc, data.cat, data.nom);
    case 'deleteTransaction':
      return deleteTransaction(data.row);
    case 'getAvailableYears':
      return getAvailableYears();
    case 'getSpreadsheetUrl':
      return getSpreadsheetUrl();
    case 'sendWeeklyReminderEmail':
      return sendWeeklyReminderEmail(Boolean(data.forceSend));
    default:
      throw new Error('Action tidak dikenali: ' + action);
  }
}

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = params.action || 'health';
    var payload = {};
    if (params.payload) {
      payload = JSON.parse(params.payload);
    } else {
      Object.keys(params).forEach(function (key) {
        if (key !== 'action') payload[key] = params[key];
      });
    }
    var result = dispatchAction(action, payload);
    if (result && result.error) return jsonError(result.error);
    if (result && result.status === 'error') return jsonError(result.message || 'Operasi gagal', result);
    return jsonSuccess(result);
  } catch (err) {
    return jsonError(err && err.message ? err.message : String(err));
  }
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var body = JSON.parse(raw);
    var action = body && body.action ? String(body.action).trim() : '';
    if (!action) {
      return jsonError('Parameter "action" wajib disertakan.');
    }
    var result = dispatchAction(action, body.payload || {});
    if (result && result.error) return jsonError(result.error);
    if (result && result.status === 'error') return jsonError(result.message || 'Operasi gagal', result);
    return jsonSuccess(result);
  } catch (err) {
    return jsonError(err && err.message ? err.message : String(err));
  }
}

function getDashboardData(targetMonth, targetYear) {
  Logger.log("getDashboardData called with m=" + targetMonth + ", y=" + targetYear);
  const sheet = SS.getSheetByName(SHEET_NAME);
  if (!sheet) {
    Logger.log("Error: Sheet " + SHEET_NAME + " not found");
    return { error: "Sheet tidak ditemukan!" };
  }

  const data = sheet.getDataRange().getValues();
  const rows = data.slice(1);

  const now = new Date();
  const parsedMonth = parseInt(targetMonth, 10);
  const parsedYear = parseInt(targetYear, 10);
  const m = Number.isInteger(parsedMonth) && parsedMonth >= 0 && parsedMonth <= 11 ? parsedMonth : now.getMonth();
  const y = Number.isInteger(parsedYear) && parsedYear > 1900 ? parsedYear : now.getFullYear();

  // ============================================================
  // MONTHLY (Laporan): only transactions in year=y, month=m
  // ============================================================
  let summary = { in: 0, out: 0, internalIn: 0, internalOut: 0 };
  let initialBalance = 0;
  let history = [];
  let monthlyChart = Array(12).fill(0).map(() => ({ in: 0, out: 0 }));
  let monthlyCategoryRealizationByKey = {};
  let monthlyCategoryTotalsByKey = {};
  let monthlyTopExpenses = {};
  let monthlyPribadiByCatKey = {};
  let monthlyRumahByCatKey = {};
  let monthlyAnalysis = { needs: 0, wants: 0, savings: 0, hasInvestment: false };
  let ratios = { pribadi: 0, rumah: 0 };
  let weeklyExpenses = Array(5).fill(0);

  // ============================================================
  // YTD ANNUAL (Annual): transactions in year=y, month=0..m
  // ============================================================
  let ytdSummary = { in: 0, out: 0, internalIn: 0, internalOut: 0 };
  let ytdCategoryRealizationByKey = {};   // expense by category (YTD)
  let ytdCategoryTotalsByKey = {};        // all by category (YTD)
  let ytdTopExpenses = {};                // expense by desc (YTD, for top merchant)
  let ytdPribadiByCatKey = {};
  let ytdRumahByCatKey = {};
  let ytdRatios = { pribadi: 0, rumah: 0 };
  let ytdAnalysis = { needs: 0, wants: 0, savings: 0, hasInvestment: false };
  let ytdMonthlyFrequency = Array(12).fill(0);
  let ytdTotalNominal = 0;
  let ytdTotalTrxCount = 0;

  // ============================================================
  // FULL-YEAR (for 12-month chart on dashboard only)
  // ============================================================
  let annualMonthlyFrequency = Array(12).fill(0);
  let annualTotalNominal = 0;
  let annualTotalTrxCount = 0;
  let annualCategoryMonthlyByKey = {};
  let annualIncomeCategoryMonthlyByKey = {};

  let categoryLabelsByKey = {};
  let latestDataDate = null;

  const filterDate = new Date(y, m, 1);
  const zone = Session.getScriptTimeZone();
  const years = new Set();
  years.add(now.getFullYear());

  // ---- Shared keyword lists (identical between monthly & YTD) ----
  const KW_SAVINGS = ['investasi', 'saham', 'reksadana', 'crypto', 'obligasi', 'emas', 'invest', 'saving', 'tabungan', 'deposito', 'dana darurat', 'simpanan'];
  const KW_INVEST  = ['investasi', 'saham', 'reksadana', 'crypto', 'obligasi', 'emas', 'invest'];
  const KW_NEEDS   = ['makanan', 'konsumsi', 'kuliner', 'makan', 'transportasi', 'bensin', 'gojek', 'grab', 'tagihan', 'listrik', 'air', 'wifi', 'internet', 'pulsa', 'kesehatan', 'dokter', 'obat', 'rumah', 'kontrakan', 'kost', 'kos', 'pendidikan', 'sekolah', 'kuliah', 'wajib', 'supermarket', 'pasar', 'belanja bulanan'];
  const KW_WANTS   = ['hiburan', 'nonton', 'bioskop', 'nongkrong', 'cafe', 'kopi', 'starbucks', 'hobi', 'hobby', 'belanja', 'mall', 'shopping', 'langganan', 'netflix', 'spotify', 'youtube', 'disney', 'lifestyle', 'gaya hidup', 'pribadi', 'jalan-jalan', 'liburan', 'travel'];

  function classifyExpense(catLower, descLower, analysisObj) {
    const isSavings = KW_SAVINGS.some(kw => catLower.includes(kw) || descLower.includes(kw));
    const isNeeds   = KW_NEEDS.some(kw => catLower.includes(kw) || descLower.includes(kw));
    const isWants   = KW_WANTS.some(kw => catLower.includes(kw) || descLower.includes(kw));

    if (isSavings) {
      // Savings wins over others
      return; // handled separately below
    }
    return { isSavings, isNeeds, isWants };
  }

  rows.forEach((row, index) => {
    const dateObj = parseDateValue(row[0]);
    if (!dateObj || isNaN(dateObj.getTime())) return;
    if (!latestDataDate || dateObj > latestDataDate) latestDataDate = dateObj;

    const yearStr  = Utilities.formatDate(dateObj, zone, "yyyy");
    const monthStr = Utilities.formatDate(dateObj, zone, "MM");
    const year  = parseInt(yearStr);
    const month = parseInt(monthStr) - 1; // 0-indexed

    years.add(year);

    let jenis   = normalizeTransactionType(row[1]);
    const nominal = parseCurrencyValue(row[4]);
    const cat     = String(row[3] || "Lainnya").trim();
    const catKey  = normalizeCategoryKey(cat) || "lainnya";
    const catLower = cat.toLowerCase();
    if (!categoryLabelsByKey[catKey]) categoryLabelsByKey[catKey] = cat || "Lainnya";
    let colF  = String(row[5] || "").trim().toLowerCase();
    const desc  = String(row[2] || "").trim().toLowerCase();

    const isSaving = (catLower === 'saving' || catLower.startsWith('saving') || colF.includes('saving'));
    if (isSaving && !colF.includes('saving')) {
      colF = 'saving';
    }

    const isTarik = (desc === 'tarik' || desc.startsWith('tarik') || desc.startsWith('penarikan'));
    const isTarikSaving = isTarik && isSaving;
    if (isTarikSaving) {
      jenis = 'OUT';
    }

    // ── 1. Initial Balance (everything before the selected month) ──
    const transactionDateStr = Utilities.formatDate(dateObj, zone, "yyyy-MM-dd");
    const filterDateStr      = Utilities.formatDate(filterDate, zone, "yyyy-MM-dd");
    if (transactionDateStr < filterDateStr) {
      if (jenis === 'INCOME') initialBalance += nominal;
      else if (jenis === 'EXPENSE') initialBalance -= nominal;
      else if (jenis === 'IN') initialBalance -= nominal;  // Internal: deducts from main balance
      else if (jenis === 'OUT') {
        // Internal OUT:
        // Jika Kategori = Saving:
        // - Jika deskripsi adalah 'Tarik' -> menambah saldo utama
        // - Jika deskripsi bukan 'Tarik' -> saldo utama tidak boleh bertambah maupun berkurang
        // Jika Kategori bukan Saving -> menambah saldo utama
        if (isSaving) {
          if (isTarik) {
            initialBalance += nominal;
          }
        } else {
          initialBalance += nominal;
        }
      }
    }

    // ── 2. Full-year chart (all months of selected year, for dashboard chart) ──
    // IN/OUT are internal transfers — excluded from Income/Expense chart data
    if (year === y) {
      annualMonthlyFrequency[month] += 1;
      annualTotalTrxCount += 1;
      annualTotalNominal += nominal;
      if (jenis === 'INCOME') {
        monthlyChart[month].in += nominal;
        if (!annualIncomeCategoryMonthlyByKey[catKey]) {
          annualIncomeCategoryMonthlyByKey[catKey] = Array(12).fill(0);
        }
        annualIncomeCategoryMonthlyByKey[catKey][month] += nominal;
      } else if (jenis === 'EXPENSE') {
        monthlyChart[month].out += nominal;
        if (!annualCategoryMonthlyByKey[catKey]) {
          annualCategoryMonthlyByKey[catKey] = Array(12).fill(0);
        }
        annualCategoryMonthlyByKey[catKey][month] += nominal;
      }
      // jenis === 'IN' || jenis === 'OUT' → intentionally excluded from chart
    }

    // ── 3. Monthly (Laporan) — only year=y, month=m ──
    if (year === y && month === m) {
      // IN/OUT are internal transfers — excluded from all income/expense statistics
      const isInternal = (jenis === 'IN' || jenis === 'OUT');

      if (!isInternal) {
        monthlyCategoryTotalsByKey[catKey] = (monthlyCategoryTotalsByKey[catKey] || 0) + nominal;
      }

      if (jenis === 'INCOME') {
        summary.in += nominal;
      } else if (jenis === 'EXPENSE') {
        summary.out += nominal;
        monthlyCategoryRealizationByKey[catKey] = (monthlyCategoryRealizationByKey[catKey] || 0) + nominal;

        const day = dateObj.getDate();
        const weekIdx = Math.min(4, Math.floor((day - 1) / 7));
        weeklyExpenses[weekIdx] += nominal;

        const expenseLabel = String(row[2] || row[3] || "Tanpa Keterangan").trim() || "Tanpa Keterangan";
        monthlyTopExpenses[expenseLabel] = (monthlyTopExpenses[expenseLabel] || 0) + nominal;

        if (colF.includes("pribadi")) {
          ratios.pribadi += nominal;
          monthlyPribadiByCatKey[catKey] = (monthlyPribadiByCatKey[catKey] || 0) + nominal;
        }
        if (colF.includes("rumah")) {
          ratios.rumah += nominal;
          monthlyRumahByCatKey[catKey] = (monthlyRumahByCatKey[catKey] || 0) + nominal;
        }

        // Monthly 50/30/20
        const mIsNeeds   = KW_NEEDS.some(kw => catLower.includes(kw) || desc.includes(kw));
        const mIsWants   = KW_WANTS.some(kw => catLower.includes(kw) || desc.includes(kw));

        if (KW_INVEST.some(kw => catLower.includes(kw) || desc.includes(kw))) {
          monthlyAnalysis.hasInvestment = true;
        }

        if (mIsWants) {
          monthlyAnalysis.wants += nominal;
        } else {
          monthlyAnalysis.needs += nominal;
        }
      } else if (jenis === 'IN') {
        summary.internalIn += nominal;
        if (isSaving) {
          monthlyAnalysis.savings += nominal;
        }
      } else if (jenis === 'OUT') {
        // Logika Transaksi Jenis OUT:
        // Jika Kategori = Saving:
        // 1. Mengurangi saldo Saving sesuai nominal transaksi (baik Tarik maupun bukan Tarik).
        // 2. Jika deskripsi adalah 'Tarik', nominal transaksi menambah saldo utama (summary.internalOut += nominal).
        // 3. Jika deskripsi bukan 'Tarik', saldo utama tidak boleh bertambah maupun berkurang.
        // Jika Kategori bukan Saving: menambah saldo utama secara default.
        if (isSaving) {
          monthlyAnalysis.savings -= nominal;
          if (isTarik) {
            summary.internalOut += nominal;
          }
        } else {
          summary.internalOut += nominal;
        }
      }

      // Always push to history so internal transfers are visible in the UI table
      history.push([
        Utilities.formatDate(dateObj, zone, "dd/MM/yy"),
        isTarikSaving ? 'OUT' : (jenis === 'OUT' || jenis === 'IN' ? jenis : row[1]),
        row[2],
        row[3],
        nominal,
        (isSaving && !colF.includes('saving')) ? 'saving' : (row[5] ? row[5] + "" : (isSaving ? 'saving' : "")),
        index + 2
      ]);
    }

    // ── 4. YTD Annual — year=y, month=0..m (identical logic as monthly, wider scope) ──
    // IN/OUT are internal transfers — excluded from all YTD income/expense statistics
    if (year === y && month <= m) {
      ytdMonthlyFrequency[month] += 1;
      ytdTotalTrxCount += 1;
      ytdTotalNominal += nominal;

      const isInternalYtd = (jenis === 'IN' || jenis === 'OUT');

      if (!isInternalYtd) {
        ytdCategoryTotalsByKey[catKey] = (ytdCategoryTotalsByKey[catKey] || 0) + nominal;
      }

      if (jenis === 'INCOME') {
        ytdSummary.in += nominal;
      } else if (jenis === 'EXPENSE') {
        ytdSummary.out += nominal;
        ytdCategoryRealizationByKey[catKey] = (ytdCategoryRealizationByKey[catKey] || 0) + nominal;

        const expenseLabel = String(row[2] || row[3] || "Tanpa Keterangan").trim() || "Tanpa Keterangan";
        ytdTopExpenses[expenseLabel] = (ytdTopExpenses[expenseLabel] || 0) + nominal;

        if (colF.includes("pribadi")) {
          ytdRatios.pribadi += nominal;
          ytdPribadiByCatKey[catKey] = (ytdPribadiByCatKey[catKey] || 0) + nominal;
        }
        if (colF.includes("rumah")) {
          ytdRatios.rumah += nominal;
          ytdRumahByCatKey[catKey] = (ytdRumahByCatKey[catKey] || 0) + nominal;
        }

        // YTD 50/30/20 — identical keyword mapping as monthly
        const yIsNeeds   = KW_NEEDS.some(kw => catLower.includes(kw) || desc.includes(kw));
        const yIsWants   = KW_WANTS.some(kw => catLower.includes(kw) || desc.includes(kw));

        if (KW_INVEST.some(kw => catLower.includes(kw) || desc.includes(kw))) {
          ytdAnalysis.hasInvestment = true;
        }

        if (yIsWants) {
          ytdAnalysis.wants += nominal;
        } else {
          ytdAnalysis.needs += nominal;
        }
      } else if (jenis === 'IN') {
        ytdSummary.internalIn += nominal;
        if (isSaving) {
          ytdAnalysis.savings += nominal;
        }
      } else if (jenis === 'OUT') {
        if (isSaving) {
          ytdAnalysis.savings -= nominal;
          if (isTarik) {
            ytdSummary.internalOut += nominal;
          }
        } else {
          ytdSummary.internalOut += nominal;
        }
      }
    }
  });

  Logger.log("Finished row processing.");
  Logger.log("summary.in=" + summary.in + ", summary.out=" + summary.out);
  Logger.log("ytdSummary.in=" + ytdSummary.in + ", ytdSummary.out=" + ytdSummary.out);

  // ── Fetch Budget Data ──
  let budgetLimits    = {};
  let budgetOrder     = [];
  let budgetOrderKeys = [];
  let budgetByKey     = {};
  let budgetLabelByKey = {};
  let totalInvestasi   = 0;  // Budget!N5 — Total Dana Investasi
  let budgetBulanan    = 0;  // Budget!N3 — Budget Bulanan
  let annualBudgetSummary = { rasioActual: 0, rasioBudget: 0, rumahActual: 0, rumahBudget: 0, pribadiActual: 0, pribadiBudget: 0 };
  let annualTotalAset = 0;  // Budget!H7 — Total Aset
  let investasiPortofolio = {   // Investment portfolio KPIs
    saldo:    0,  // Budget!N7  — Saldo (total nilai portofolio)
    asset:    0,  // Budget!N9  — Total aset investasi
    dana:     0,  // Budget!N5  — Dana investasi (tunai/available)
    modal:    0,  // Budget!N11 — Modal / harga beli
    trading:  0,  // Budget!N13 — Nilai portofolio trading (saham/crypto/forex)
    emas:     0   // Budget!N15 — Nilai investasi emas
  };
  const budgetSheet = SS.getSheetByName("Budget");
  if (budgetSheet) {
    const budgetData = budgetSheet.getRange("A1:D16").getValues();
    budgetData.forEach(row => {
      const leftBudget = parseCurrencyValue(row[1]);
      if (row[0] && leftBudget > 0) {
        let cat = String(row[0]).trim();
        const catKey = normalizeCategoryKey(cat);
        if (catKey) {
          budgetLabelByKey[catKey] = cat;
          budgetByKey[catKey] = leftBudget;
          budgetLimits[cat] = leftBudget;
          if (!budgetOrder.includes(cat)) budgetOrder.push(cat);
          if (!budgetOrderKeys.includes(catKey)) budgetOrderKeys.push(catKey);
        }
      }
      const rightBudget = parseCurrencyValue(row[3]);
      if (row[2] && rightBudget > 0) {
        let cat = String(row[2]).trim();
        const catKey = normalizeCategoryKey(cat);
        if (catKey) {
          budgetLabelByKey[catKey] = cat;
          budgetByKey[catKey] = rightBudget;
          budgetLimits[cat] = rightBudget;
          if (!budgetOrder.includes(cat)) budgetOrder.push(cat);
          if (!budgetOrderKeys.includes(catKey)) budgetOrderKeys.push(catKey);
        }
      }
    });

    // ── Total Dana Investasi dari Budget!N11 & Budget Bulanan dari Budget!N3 ──
    try {
      const investasiCell = budgetSheet.getRange("N11").getValue();
      totalInvestasi = parseCurrencyValue(investasiCell);
      const budgetCell = budgetSheet.getRange("N3").getValue();
      budgetBulanan = parseCurrencyValue(budgetCell);
    } catch(e) {
      Logger.log("Warning: Could not read Budget N11 or N3 — " + e);
      totalInvestasi = 0;
      budgetBulanan = 0;
    }

    // ── Investasi Portfolio KPIs (Budget!N10, N11, N12, P14, P15) ──
    // Saldo = Asset + Dana (dihitung di client)
    try {
      const invCells = budgetSheet.getRangeList(["N10","N11","N12","P14","P15", "N1", "N3", "N2", "O1"]).getRanges();
      investasiPortofolio = {
        asset:        parseCurrencyValue(invCells[0].getValue()),  // N10 — Total aset investasi
        dana:         parseCurrencyValue(invCells[1].getValue()),  // N11 — Dana investasi (tunai/available)
        modal:        parseCurrencyValue(invCells[2].getValue()),  // N12 — Modal / harga beli (untuk P/L)
        emas:         parseCurrencyValue(invCells[3].getValue()),  // P14 — Nilai investasi emas
        trading:      parseCurrencyValue(invCells[4].getValue()),   // P15 — Trading (saham/crypto/forex)
        profitRatio:  (invCells[5].getValue() * 100),               // N1  — Profit / Loss Ratio (%)
        tradingRatio: (invCells[6].getValue() * 100),               // N3  — Trading Ratio (%)
        emasRatio:    (invCells[7].getValue() * 100),               // N2  — Emas Ratio (%)
        profitValue:  parseCurrencyValue(invCells[8].getValue())    // O1  — Profit / Loss Nominal
      };
    } catch(e) {
      Logger.log("Warning: Could not read investasi portfolio cells — " + e);
    }

    // ── Annual Budget Summary Cells (H1, L1, H3, L3, H2, L2, H7) ──
    try {
      const annualBudgetCells = budgetSheet.getRangeList(["H1","L1","H3","L3","H2","L2","H7"]).getRanges();
      annualBudgetSummary = {
        rasioActual:   parseCurrencyValue(annualBudgetCells[0].getValue()),  // H1
        rasioBudget:   parseCurrencyValue(annualBudgetCells[1].getValue()),  // L1
        rumahActual:   parseCurrencyValue(annualBudgetCells[2].getValue()),  // H3
        rumahBudget:   parseCurrencyValue(annualBudgetCells[3].getValue()),  // L3
        pribadiActual: parseCurrencyValue(annualBudgetCells[4].getValue()),  // H2
        pribadiBudget: parseCurrencyValue(annualBudgetCells[5].getValue())   // L2
      };
      annualTotalAset = parseCurrencyValue(annualBudgetCells[6].getValue());  // H7
    } catch(e) {
      Logger.log("Warning: Could not read annual budget summary cells — " + e);
      annualBudgetSummary = { rasioActual: 0, rasioBudget: 0, rumahActual: 0, rumahBudget: 0, pribadiActual: 0, pribadiBudget: 0 };
      annualTotalAset = 0;
    }
  }

  // ── Fetch Annual Budget Data from Sheet 'Tahunan' (Range L31:N73) ──
  let tahunanBudgetByKey = {};
  let tahunanBudgetLabelByKey = {};
  let tahunanBudgetOrderKeys = [];
  const tahunanSheet = SS.getSheetByName("Tahunan");
  if (tahunanSheet) {
    try {
      const tahunanData = tahunanSheet.getRange("L31:N73").getValues();
      tahunanData.forEach(row => {
        const cat = String(row[0] || "").trim(); // Column L (Kategori L31:L73)
        const budgetVal = parseCurrencyValue(row[2]); // Column N (Budget N31:N73)
        if (cat) {
          const catKey = normalizeCategoryKey(cat);
          if (catKey) {
            tahunanBudgetLabelByKey[catKey] = cat;
            tahunanBudgetByKey[catKey] = budgetVal;
            if (!tahunanBudgetOrderKeys.includes(catKey)) {
              tahunanBudgetOrderKeys.push(catKey);
            }
          }
        }
      });
    } catch(e) {
      Logger.log("Warning: Could not read Tahunan L31:N73 — " + e);
    }
  }

  // ── Remap category keys → display labels ──
  const remapCategoryTotals = (totalsByKey) => {
    const remapped = {};
    Object.keys(totalsByKey || {}).forEach(catKey => {
      const label = budgetLabelByKey[catKey] || categoryLabelsByKey[catKey] || "Lainnya";
      remapped[label] = (remapped[label] || 0) + (totalsByKey[catKey] || 0);
    });
    return remapped;
  };

  const monthlyCategoryRealization = remapCategoryTotals(monthlyCategoryRealizationByKey);
  const monthlyCategoryTotals      = remapCategoryTotals(monthlyCategoryTotalsByKey);
  const ytdCategoryRealization     = remapCategoryTotals(ytdCategoryRealizationByKey);
  const ytdCategoryTotals          = remapCategoryTotals(ytdCategoryTotalsByKey);

  // ── Annual Category Monthly Expenses (12 months) ──
  let annualCategoryMonthly = {};
  Object.keys(annualCategoryMonthlyByKey).forEach(catKey => {
    const label = budgetLabelByKey[catKey] || categoryLabelsByKey[catKey] || "Lainnya";
    if (!annualCategoryMonthly[label]) {
      annualCategoryMonthly[label] = Array(12).fill(0);
    }
    for (let i = 0; i < 12; i++) {
      annualCategoryMonthly[label][i] += annualCategoryMonthlyByKey[catKey][i];
    }
  });

  Object.keys(budgetLimits).forEach(cat => {
    if (!annualCategoryMonthly[cat]) {
      annualCategoryMonthly[cat] = Array(12).fill(0);
    }
  });

  // ── Annual Income Category Monthly (12 months) ──
  let annualIncomeCategoryMonthly = {
    "Gaji": Array(12).fill(0),
    "TPP": Array(12).fill(0),
    "Bonus": Array(12).fill(0)
  };
  Object.keys(annualIncomeCategoryMonthlyByKey).forEach(catKey => {
    let targetCat = null;
    if (catKey === 'gaji' || catKey.includes('gaji')) targetCat = 'Gaji';
    else if (catKey === 'tpp' || catKey.includes('tpp')) targetCat = 'TPP';
    else if (catKey === 'bonus' || catKey.includes('bonus')) targetCat = 'Bonus';

    if (targetCat) {
      for (let i = 0; i < 12; i++) {
        annualIncomeCategoryMonthly[targetCat][i] += annualIncomeCategoryMonthlyByKey[catKey][i];
      }
    }
  });

  // ── Monthly budget realization (Laporan) ──
  const monthlyBudgetRealization = Object.keys(monthlyCategoryRealizationByKey || {})
    .map(catKey => {
      const actual = monthlyCategoryRealizationByKey[catKey] || 0;
      const ytdTotal = ytdCategoryRealizationByKey[catKey] || 0;
      const budget = ytdTotal / (m + 1);
      return {
        keterangan: budgetLabelByKey[catKey] || categoryLabelsByKey[catKey] || "Lainnya",
        ratio: summary.in > 0 ? (actual / summary.in) * 100 : "-",
        budget: budget,
        actual: actual,
        usage: budget > 0 ? (actual / budget) * 100 : 0,
        order: budgetOrderKeys.includes(catKey) ? budgetOrderKeys.indexOf(catKey) : 999
      };
    })
    .filter(item => item.actual > 0)
    .sort((a, b) => (a.order - b.order) || (b.actual - a.actual) || a.keterangan.localeCompare(b.keterangan))
    .map(({ order, ...item }) => item);

  // ── YTD budget realization (Annual) — matched with sheet Tahunan L31:N73 ──
  const ytdMonths = m + 1;
  const ytdBudgetRealization = Object.keys(ytdCategoryRealizationByKey || {})
    .map(catKey => {
      const actual = ytdCategoryRealizationByKey[catKey] || 0;
      const budget = (tahunanSheet && tahunanBudgetByKey[catKey] !== undefined)
        ? tahunanBudgetByKey[catKey]
        : ((budgetByKey[catKey] || 0) * ytdMonths);
      return {
        keterangan: tahunanBudgetLabelByKey[catKey] || budgetLabelByKey[catKey] || categoryLabelsByKey[catKey] || "Lainnya",
        ratio: ytdSummary.in > 0 ? (actual / ytdSummary.in) * 100 : "-",
        budget: budget,
        actual: actual,
        usage: budget > 0 ? (actual / budget) * 100 : 0,
        order: tahunanBudgetOrderKeys.includes(catKey)
          ? tahunanBudgetOrderKeys.indexOf(catKey)
          : (budgetOrderKeys.includes(catKey) ? budgetOrderKeys.indexOf(catKey) : 999)
      };
    })
    .filter(item => item.actual > 0)
    .sort((a, b) => (a.order - b.order) || (b.actual - a.actual) || a.keterangan.localeCompare(b.keterangan))
    .map(({ order, ...item }) => item);

  // ── Build budget category card lists (pribadi / rumah) ──
  const buildBudgetByTag = (tagByCatKey, scaleMultiplier = 1) => {
    const seenKeys = new Set();
    return Object.keys(tagByCatKey || {})
      .map(catKey => {
        if (seenKeys.has(catKey)) return null;
        seenKeys.add(catKey);
        const budget = (budgetByKey[catKey] || 0) * scaleMultiplier;
        return {
          keterangan: budgetLabelByKey[catKey] || categoryLabelsByKey[catKey] || "Lainnya",
          budget: budget,
          order: budgetOrderKeys.includes(catKey) ? budgetOrderKeys.indexOf(catKey) : 999
        };
      })
      .filter(item => item !== null && item.budget > 0)
      .sort((a, b) => (a.order - b.order) || a.keterangan.localeCompare(b.keterangan))
      .map(({ order, ...item }) => item);
  };

  const monthlyBudgetPribadi = buildBudgetByTag(monthlyPribadiByCatKey, 1);
  const monthlyBudgetRumah   = buildBudgetByTag(monthlyRumahByCatKey, 1);
  const ytdBudgetPribadi     = buildBudgetByTag(ytdPribadiByCatKey, ytdMonths);
  const ytdBudgetRumah       = buildBudgetByTag(ytdRumahByCatKey, ytdMonths);

  const ytdBudgetLimits = {};
  Object.keys(budgetLimits).forEach(cat => {
    ytdBudgetLimits[cat] = budgetLimits[cat] * ytdMonths;
  });

  const sortedYears = Array.from(years).sort((a, b) => b - a);

  // Ensure arrays are safe
  const safeAnnualMonthlyFrequency = Array.isArray(annualMonthlyFrequency) && annualMonthlyFrequency.length === 12
    ? annualMonthlyFrequency
    : [0,0,0,0,0,0,0,0,0,0,0,0];
  const safeYtdMonthlyFrequency = Array.isArray(ytdMonthlyFrequency) && ytdMonthlyFrequency.length === 12
    ? ytdMonthlyFrequency
    : [0,0,0,0,0,0,0,0,0,0,0,0];

  Logger.log("ytdSummary=" + JSON.stringify(ytdSummary));
  Logger.log("ytdAnalysis=" + JSON.stringify(ytdAnalysis));

  return {
    // ── Monthly (Laporan) ──
    totalInvestasi: totalInvestasi,  // Budget!N5
    budgetBulanan: budgetBulanan,    // Budget!N3
    summary: summary,
    ratios: ratios,
    weeklyExpenses: weeklyExpenses,
    initialBalance: initialBalance,
    monthlyChart: monthlyChart,
    monthlyCategoryRealization: monthlyCategoryRealization,
    monthlyCategoryTotals: monthlyCategoryTotals,
    monthlyBudgetRealization: monthlyBudgetRealization,
    monthlyBudgetPribadi: monthlyBudgetPribadi,
    monthlyBudgetRumah: monthlyBudgetRumah,
    monthlyTopExpenses: monthlyTopExpenses,
    monthlyAnalysis: monthlyAnalysis,
    history: history.reverse(),

    // ── YTD Annual (Jan → selected month) ──
    ytdSummary: ytdSummary,
    ytdRatios: ytdRatios,
    ytdAnalysis: ytdAnalysis,
    ytdCategoryRealization: ytdCategoryRealization,
    ytdCategoryTotals: ytdCategoryTotals,
    ytdBudgetRealization: ytdBudgetRealization,
    ytdBudgetPribadi: ytdBudgetPribadi,
    ytdBudgetRumah: ytdBudgetRumah,
    ytdTopExpenses: ytdTopExpenses,
    ytdMonthlyFrequency: safeYtdMonthlyFrequency,
    ytdTotalNominal: ytdTotalNominal,
    ytdTotalTrxCount: ytdTotalTrxCount,

    // ── Full-year chart (dashboard 12-month line chart) ──
    annualMonthlyFrequency: safeAnnualMonthlyFrequency,
    annualTotalNominal: annualTotalNominal,
    annualTotalTrxCount: annualTotalTrxCount,
    annualCategoryMonthly: annualCategoryMonthly,
    annualIncomeCategoryMonthly: annualIncomeCategoryMonthly,

    // ── Shared ──
    budgetLimits: budgetLimits,
    ytdBudgetLimits: ytdBudgetLimits,
    budgetOrder: budgetOrder,
    annualBudgetSummary: annualBudgetSummary,
    annualTotalAset: annualTotalAset,  // Budget!H7
    investasiPortofolio: investasiPortofolio,  // Budget!N7,N9,N5,N11,N13,N15
    selectedMonth: targetMonth,
    selectedYear: y,
    availableYears: sortedYears,
    latestDataYear: latestDataDate ? latestDataDate.getFullYear() : null,
    latestDataMonth: latestDataDate ? latestDataDate.getMonth() : null
  };
}

function addBulkTransactions(transactions) {
  try {
    const sheet = SS.getSheetByName(SHEET_NAME);
    if (!sheet) return { status: "error", message: "Sheet not found", saved: 0, errors: [] };

    if (!Array.isArray(transactions) || transactions.length === 0) {
      return { status: "error", message: "Tidak ada transaksi untuk disimpan.", saved: 0, errors: [] };
    }

    const now = new Date();
    const errors = [];
    let saved = 0;

    transactions.forEach(function(item, idx) {
      var val = (item && item.value) ? String(item.value).trim() : '';
      if (!val) {
        errors.push({ index: idx, message: "Baris " + (idx + 1) + " kosong." });
        return;
      }

      var parts = val.split(',').map(function(p) { return p.trim(); });
      if (parts.length < 3) {
        errors.push({ index: idx, message: "Baris " + (idx + 1) + ": Format salah (Deskripsi, Kategori, Nominal)." });
        return;
      }

      var desc = parts[0];
      var cat  = parts[1];
      var nom  = parseCurrencyValue(parts[2]);

      if (isNaN(nom) || nom <= 0) {
        errors.push({ index: idx, message: "Baris " + (idx + 1) + ": Nominal tidak valid." });
        return;
      }

      // Write only columns A (Date), C (Deskripsi), D (Kategori), E (Nominal).
      // Column B (Jenis) and Column F (Budget) are formula columns — do NOT overwrite them.
      var newRow = sheet.getLastRow() + 1;
      sheet.getRange(newRow, 1).setValue(now);  // Col A: Date
      sheet.getRange(newRow, 3).setValue(desc); // Col C: Deskripsi
      sheet.getRange(newRow, 4).setValue(cat);  // Col D: Kategori
      sheet.getRange(newRow, 5).setValue(nom);  // Col E: Nominal
      saved++;
    });

    if (saved === 0) {
      return { status: "error", message: "Tidak ada transaksi yang berhasil disimpan.", saved: 0, errors: errors };
    }

    return { status: "success", saved: saved, errors: errors };
  } catch (e) {
    return { status: "error", message: e.toString(), saved: 0, errors: [] };
  }
}

function addQuickTransaction(val) {
  try {
    const sheet = SS.getSheetByName(SHEET_NAME);
    if (!sheet) return { status: "error", message: "Sheet not found" };

    const parts = val.split(',').map(p => p.trim());
    if (parts.length < 3) return { status: "error", message: "Format salah (Deskripsi, Kategori, Nominal)" };

    const desc = parts[0];
    const cat = parts[1];
    const nom = parseCurrencyValue(parts[2]);

    if (isNaN(nom) || nom <= 0) return { status: "error", message: "Nominal tidak valid" };

    const descLower = desc.trim().toLowerCase();
    const catLower  = cat.trim().toLowerCase();
    const now = new Date();

    // Write only columns A (Date), C (Deskripsi), D (Kategori), E (Nominal).
    // Column B (Jenis) and Column F (Budget) are formula columns — do NOT overwrite them.
    const newRow = sheet.getLastRow() + 1;
    sheet.getRange(newRow, 1).setValue(now);  // Col A: Date
    sheet.getRange(newRow, 3).setValue(desc); // Col C: Deskripsi
    sheet.getRange(newRow, 4).setValue(cat);  // Col D: Kategori
    sheet.getRange(newRow, 5).setValue(nom);  // Col E: Nominal

    return { status: "success" };
  } catch (e) {
    return { status: "error", message: e.toString() };
  }
}

function updateTransaction(row, date, type, desc, cat, nom) {
  try {
    const sheet = SS.getSheetByName(SHEET_NAME);
    const rowIndex = parseInt(row, 10);
    if (isNaN(rowIndex) || rowIndex < 2) throw new Error("Invalid row index.");

    // Write only columns A (Date), C (Deskripsi), D (Kategori), E (Nominal).
    // Column B (Jenis) and Column F (Budget) are formula columns — do NOT overwrite them.
    sheet.getRange(rowIndex, 1).setValue(new Date(date)); // Col A: Date
    sheet.getRange(rowIndex, 3).setValue(desc);            // Col C: Deskripsi
    sheet.getRange(rowIndex, 4).setValue(cat);             // Col D: Kategori
    sheet.getRange(rowIndex, 5).setValue(nom);             // Col E: Nominal
    return { status: "success" };
  } catch (e) {
    return { status: "error", message: e.toString() };
  }
}

function deleteTransaction(row) {
  try {
    const sheet = SS.getSheetByName(SHEET_NAME);
    const rowIndex = parseInt(row, 10);
    if (isNaN(rowIndex) || rowIndex < 2) {
      throw new Error("Invalid row index.");
    }
    sheet.deleteRow(rowIndex);
    return { status: "success" };
  } catch (e) {
    return { status: "error", message: e.toString() };
  }
}

function getAvailableYears() {
  const sheet = SS.getSheetByName(SHEET_NAME);
  const data = sheet.getDataRange().getValues();
  const years = new Set();
  data.slice(1).forEach(row => {
    const d = new Date(row[0]);
    if (!isNaN(d.getTime())) years.add(d.getFullYear());
  });
  const now = new Date().getFullYear();
  years.add(now);
  return Array.from(years).sort((a, b) => b - a);
}

function getSpreadsheetUrl() {
  return SS.getUrl();
}

// ==============================================================================
// GMAIL WEEKLY REMINDER GENERATOR & TIME-DRIVEN TRIGGER
// ==============================================================================

/**
 * Format angka nominal rupiah (IDR).
 */
function formatCurrencyIDR(val) {
  const num = Math.round(Number(val) || 0);
  return "Rp " + num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/**
 * Menghitung kondisi saku harian terbaru berdasarkan data dashboard bulan & tahun berjalan.
 */
function getSakuHarianStatus(now, zone) {
  now = now || new Date();
  zone = zone || Session.getScriptTimeZone();
  const m = now.getMonth();
  const y = now.getFullYear();

  const data = getDashboardData(m, y);
  if (!data || data.error) {
    return {
      saldo: 0,
      sisaHari: 1,
      sakuHarian: 0,
      error: data ? data.error : "Gagal mengambil data dashboard"
    };
  }

  const currentBal = (data.summary.in || 0) - (data.summary.out || 0) - (Number(data.summary.internalIn) || 0) + (Number(data.summary.internalOut) || 0);
  const totalBal = (data.initialBalance || 0) + currentBal;
  const lastDay = new Date(y, m + 1, 0).getDate();
  const sisaHari = Math.max(1, lastDay - now.getDate() + 1);
  const sakuHarian = totalBal > 0 ? (totalBal / sisaHari) : 0;

  return {
    saldo: totalBal,
    sisaHari: sisaHari,
    sakuHarian: sakuHarian
  };
}

/**
 * Mengambil daftar kategori pada Page Laporan yang melebihi budget beserta nominal kelebihannya.
 */
function getOverBudgetCategories(now) {
  now = now || new Date();
  const m = now.getMonth();
  const y = now.getFullYear();
  const data = getDashboardData(m, y);

  if (!data || !Array.isArray(data.monthlyBudgetRealization)) {
    return [];
  }

  const overBudgetList = [];
  data.monthlyBudgetRealization.forEach(item => {
    const actual = Number(item.actual) || 0;
    const budget = Number(item.budget) || 0;
    if (budget > 0 && actual > budget) {
      const kelebihan = actual - budget;
      const usage = item.usage ? Number(item.usage) : (actual / budget) * 100;
      overBudgetList.push({
        kategori: item.keterangan || "Lainnya",
        budget: budget,
        actual: actual,
        kelebihan: kelebihan,
        usage: usage
      });
    }
  });

  overBudgetList.sort((a, b) => b.kelebihan - a.kelebihan);
  return overBudgetList;
}

/**
 * Mengambil tanggal jadwal dari sheet 'Hitungan Kasar':
 * - Ganti Oli: Cell M27
 * - Token Listrik: Cell I9
 * dan menghitung sisa hari terhadap tanggal hari ini serta status jatuh tempo.
 */
function getScheduleReminders(now, zone) {
  now = now || new Date();
  zone = zone || Session.getScriptTimeZone();

  const todayYear = parseInt(Utilities.formatDate(now, zone, "yyyy"), 10);
  const todayMonth = parseInt(Utilities.formatDate(now, zone, "MM"), 10) - 1;
  const todayDate = parseInt(Utilities.formatDate(now, zone, "dd"), 10);
  const todayMidnight = new Date(todayYear, todayMonth, todayDate).getTime();

  const result = {
    gantiOli: null,
    tokenListrik: null,
    error: null
  };

  const kasarSheet = SS.getSheetByName("Hitungan Kasar");
  if (!kasarSheet) {
    result.error = "Sheet 'Hitungan Kasar' tidak ditemukan.";
    return result;
  }

  function processScheduleItem(label, cellAddress) {
    try {
      const cellValue = kasarSheet.getRange(cellAddress).getValue();
      const dateObj = parseDateValue(cellValue);
      if (!dateObj || isNaN(dateObj.getTime())) {
        return {
          label: label,
          cell: cellAddress,
          raw: cellValue,
          dateStr: "-",
          diffDays: null,
          status: "TANGGAL_TIDAK_VALID",
          statusText: "Format tanggal tidak valid atau kosong",
          isDue: false,
          badgeColor: "#6c757d"
        };
      }

      const targetYear = parseInt(Utilities.formatDate(dateObj, zone, "yyyy"), 10);
      const targetMonth = parseInt(Utilities.formatDate(dateObj, zone, "MM"), 10) - 1;
      const targetDate = parseInt(Utilities.formatDate(dateObj, zone, "dd"), 10);
      const targetMidnight = new Date(targetYear, targetMonth, targetDate).getTime();

      const diffMs = targetMidnight - todayMidnight;
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
      const formattedDate = Utilities.formatDate(dateObj, zone, "dd MMM yyyy");

      let status = "NORMAL";
      let statusText = "";
      let isDue = false;
      let badgeColor = "#10b981"; // green

      if (diffDays < 0) {
        status = "OVERDUE";
        statusText = "JATUH TEMPO! Terlewat " + Math.abs(diffDays) + " hari yang lalu (" + formattedDate + ")";
        isDue = true;
        badgeColor = "#ef4444"; // red
      } else if (diffDays === 0) {
        status = "TODAY";
        statusText = "JATUH TEMPO HARI INI! (" + formattedDate + ")";
        isDue = true;
        badgeColor = "#ef4444"; // red
      } else if (diffDays <= 3) {
        status = "URGENT";
        statusText = "Mendekati jatuh tempo: " + diffDays + " hari lagi (" + formattedDate + ")";
        isDue = true;
        badgeColor = "#f59e0b"; // amber
      } else {
        status = "SAFE";
        statusText = "Sisa " + diffDays + " hari lagi (" + formattedDate + ")";
        isDue = false;
        badgeColor = "#10b981"; // green
      }

      return {
        label: label,
        cell: cellAddress,
        dateObj: dateObj,
        dateStr: formattedDate,
        diffDays: diffDays,
        status: status,
        statusText: statusText,
        isDue: isDue,
        badgeColor: badgeColor
      };
    } catch (err) {
      return {
        label: label,
        cell: cellAddress,
        error: err.toString(),
        status: "ERROR",
        statusText: "Gagal membaca cell: " + err.message,
        isDue: false,
        badgeColor: "#6c757d"
      };
    }
  }

  result.gantiOli = processScheduleItem("Ganti Oli", "M27");
  result.tokenListrik = processScheduleItem("Token Listrik", "I9");
  return result;
}

/**
 * Membangun template HTML email reminder mingguan dengan desain modern, responsif, dan rapi.
 */
function buildWeeklyReminderHtml(data) {
  const saku = data.saku || {};
  const overBudget = data.overBudget || [];
  const schedules = data.schedules || {};
  const dateFormatted = data.dateFormatted || "";

  // Cek apakah ada jadwal yang jatuh tempo atau mendekati jatuh tempo
  const hasDueSchedule = (schedules.gantiOli && schedules.gantiOli.isDue) ||
                         (schedules.tokenListrik && schedules.tokenListrik.isDue);

  // Kartu Jadwal Ganti Oli & Listrik
  function renderScheduleCard(item, icon) {
    if (!item) return "";
    const isOverdue = item.diffDays !== null && item.diffDays <= 0;
    const bgBadge = isOverdue ? "#fee2e2" : (item.isDue ? "#fef3c7" : "#dcfce7");
    const textBadge = isOverdue ? "#b91c1c" : (item.isDue ? "#b45309" : "#15803d");
    const borderLeft = isOverdue ? "4px solid #ef4444" : (item.isDue ? "4px solid #f59e0b" : "4px solid #10b981");

    return `
      <div style="background:#ffffff; border:1px solid #e2e8f0; border-left:${borderLeft}; border-radius:10px; padding:14px 16px; margin-bottom:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <span style="font-size:14px; font-weight:700; color:#1e293b;">${icon} ${item.label} <span style="font-size:11px; color:#64748b; font-weight:400;">(${item.cell})</span></span>
          <span style="font-size:11px; font-weight:700; background:${bgBadge}; color:${textBadge}; padding:3px 8px; border-radius:12px;">
            ${item.status === 'OVERDUE' ? '⚠️ TERLEWAT' : (item.status === 'TODAY' ? '🔴 HARI INI' : (item.status === 'URGENT' ? '⚡ MENDEKATI' : '✓ AMAN'))}
          </span>
        </div>
        <div style="font-size:13px; color:#334155; font-weight:500;">
          ${item.statusText}
        </div>
      </div>
    `;
  }

  // Baris Tabel Kategori Over-Budget
  let overBudgetRows = "";
  if (overBudget.length > 0) {
    overBudgetRows = overBudget.map((item, idx) => `
      <tr style="background:${idx % 2 === 0 ? '#ffffff' : '#fff5f5'}; border-bottom:1px solid #fed7d7;">
        <td style="padding:10px 12px; font-weight:700; color:#991b1b; font-size:13px;">${item.kategori}</td>
        <td style="padding:10px 12px; text-align:right; color:#475569; font-size:12px;">${formatCurrencyIDR(item.budget)}</td>
        <td style="padding:10px 12px; text-align:right; color:#1e293b; font-size:12px; font-weight:600;">${formatCurrencyIDR(item.actual)}</td>
        <td style="padding:10px 12px; text-align:right; color:#dc2626; font-weight:700; font-size:13px;">+${formatCurrencyIDR(item.kelebihan)}</td>
        <td style="padding:10px 12px; text-align:center; font-size:11px;">
          <span style="background:#fee2e2; color:#b91c1c; padding:3px 7px; border-radius:10px; font-weight:700;">
            ${item.usage.toFixed(1)}%
          </span>
        </td>
      </tr>
    `).join("");
  }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
  </head>
  <body style="margin:0; padding:0; background-color:#f1f5f9; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color:#0f172a;">
    <div style="max-width:620px; margin:24px auto; background:#ffffff; border-radius:16px; overflow:hidden; box-shadow:0 4px 6px -1px rgba(0,0,0,0.08), 0 2px 4px -2px rgba(0,0,0,0.05); border:1px solid #e2e8f0;">
      
      <!-- HEADER -->
      <div style="background:linear-gradient(135deg, #1e293b 0%, #0f172a 100%); padding:24px 28px; text-align:left;">
        <div style="display:inline-block; font-size:11px; font-weight:700; letter-spacing:1px; text-transform:uppercase; color:#38bdf8; margin-bottom:4px;">
          FINANCE 2027 • AUTOMATED WEEKLY DIGEST
        </div>
        <h1 style="margin:0; font-size:22px; font-weight:800; color:#ffffff; letter-spacing:-0.5px;">
          Pengingat Keuangan & Jadwal
        </h1>
        <p style="margin:6px 0 0 0; font-size:13px; color:#94a3b8;">
          Jumat, ${dateFormatted}
        </p>
      </div>

      <div style="padding:24px 28px;">

        <!-- ALERT BANNER JIKA JATUH TEMPO / OVER BUDGET -->
        ${(hasDueSchedule || overBudget.length > 0) ? `
          <div style="background:#fef2f2; border:1px solid #fecaca; border-radius:12px; padding:14px 18px; margin-bottom:24px; display:flex; align-items:flex-start; gap:12px;">
            <div style="font-size:20px; line-height:1;">⚠️</div>
            <div>
              <div style="font-size:13px; font-weight:700; color:#991b1b; margin-bottom:2px;">
                Perhatian: Tindakan Diperlukan
              </div>
              <div style="font-size:12px; color:#b91c1c; line-height:1.4;">
                ${hasDueSchedule ? "• Terdapat jadwal yang sudah tiba / jatuh tempo hari ini.<br>" : ""}
                ${overBudget.length > 0 ? `• Terdapat <strong>${overBudget.length} kategori</strong> pada Page Laporan yang melebihi pagu anggaran.` : ""}
              </div>
            </div>
          </div>
        ` : `
          <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:12px; padding:12px 16px; margin-bottom:24px; font-size:12px; color:#15803d; font-weight:600;">
            ✓ Semua kategori budget terkendali dan tidak ada jadwal yang terlewat.
          </div>
        `}

        <!-- SECTION 1: SAKU HARIAN -->
        <div style="margin-bottom:24px;">
          <div style="font-size:11px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:10px;">
            💰 KONDISI SAKU HARIAN TERBARU
          </div>
          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:18px 20px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:14px;">
              <div>
                <span style="font-size:12px; color:#64748b; font-weight:600;">Jatah Saku per Hari</span>
                <div style="font-size:26px; font-weight:800; color:#d97706; margin-top:2px;">
                  ${formatCurrencyIDR(saku.sakuHarian)}
                </div>
              </div>
              <div style="text-align:right;">
                <span style="font-size:12px; color:#64748b; font-weight:600;">Sisa Waktu Bulan Ini</span>
                <div style="font-size:18px; font-weight:700; color:#1e293b; margin-top:2px;">
                  ${saku.sisaHari} <span style="font-size:13px; font-weight:500; color:#64748b;">Hari</span>
                </div>
              </div>
            </div>
            <div style="padding-top:12px; border-top:1px dashed #cbd5e1; display:flex; justify-content:space-between; font-size:12px; color:#475569;">
              <span>Saldo Berjalan (Kas Tersedia):</span>
              <strong style="color:#0f172a;">${formatCurrencyIDR(saku.saldo)}</strong>
            </div>
          </div>
        </div>

        <!-- SECTION 2: JADWAL GANTI OLI & TOKEN LISTRIK -->
        <div style="margin-bottom:24px;">
          <div style="font-size:11px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:10px;">
            🗓️ JADWAL & JATUH TEMPO (HITUNGAN KASAR)
          </div>
          ${renderScheduleCard(schedules.gantiOli, "🛢️")}
          ${renderScheduleCard(schedules.tokenListrik, "⚡")}
        </div>

        <!-- SECTION 3: EVALUASI BUDGET LAPORAN -->
        <div style="margin-bottom:20px;">
          <div style="font-size:11px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:10px;">
            📊 STATUS BUDGET BULAN INI (PAGE LAPORAN)
          </div>
          ${overBudget.length > 0 ? `
            <div style="border:1px solid #fecaca; border-radius:12px; overflow:hidden; background:#ffffff;">
              <table style="width:100%; border-collapse:collapse; text-align:left;">
                <thead>
                  <tr style="background:#fee2e2; color:#991b1b; font-size:11px; text-transform:uppercase; letter-spacing:0.5px;">
                    <th style="padding:10px 12px; font-weight:700;">Kategori</th>
                    <th style="padding:10px 12px; text-align:right; font-weight:700;">Budget</th>
                    <th style="padding:10px 12px; text-align:right; font-weight:700;">Aktual</th>
                    <th style="padding:10px 12px; text-align:right; font-weight:700;">Kelebihan</th>
                    <th style="padding:10px 12px; text-align:center; font-weight:700;">%</th>
                  </tr>
                </thead>
                <tbody>
                  ${overBudgetRows}
                </tbody>
              </table>
            </div>
          ` : `
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:16px; text-align:center; color:#16a34a; font-size:13px; font-weight:600;">
              🎉 Selamat! Tidak ada kategori yang melebihi budget pada bulan berjalan.
            </div>
          `}
        </div>

      </div>

      <!-- FOOTER -->
      <div style="background:#f8fafc; border-top:1px solid #e2e8f0; padding:16px 28px; text-align:center; font-size:11px; color:#64748b;">
        Email ini dihasilkan secara otomatis oleh sistem FINANCE 2027 setiap hari Jumat pukul 09.00.<br>
        Buka <a href="${getSpreadsheetUrl()}" style="color:#2563eb; text-decoration:none; font-weight:600;">Google Spreadsheet</a> untuk melihat rincian lengkap.
      </div>

    </div>
  </body>
  </html>
  `;
}

/**
 * Fungsi utama pengiriman reminder mingguan Gmail.
 * - Mengirim ke akun Execute As (Session.getEffectiveUser().getEmail()).
 * - Dilengkapi proteksi anti-duplikasi pengiriman pada hari yang sama.
 * 
 * @param {boolean} forceSend - Jika true, mengabaikan proteksi anti-duplikasi (untuk keperluan testing).
 */
function sendWeeklyReminderEmail(forceSend) {
  try {
    const zone = Session.getScriptTimeZone();
    const now = new Date();
    const todayStr = Utilities.formatDate(now, zone, "yyyy-MM-dd");
    const dateFormatted = Utilities.formatDate(now, zone, "dd MMMM yyyy");

    // 1. Mekanisme Anti-Duplikasi
    const props = PropertiesService.getScriptProperties();
    const lastSentDate = props.getProperty("LAST_REMINDER_SENT_DATE");

    if (!forceSend && lastSentDate === todayStr) {
      Logger.log("sendWeeklyReminderEmail: Reminder sudah dikirim hari ini (" + todayStr + "). Pengiriman dilewati.");
      return {
        status: "skipped",
        message: "Reminder sudah dikirim hari ini (" + todayStr + ")."
      };
    }

    // 2. Tentukan Penerima (Akun Execute As)
    const effectiveUser = Session.getEffectiveUser();
    const activeUser = Session.getActiveUser();
    const recipient = (effectiveUser && effectiveUser.getEmail()) || (activeUser && activeUser.getEmail());

    if (!recipient) {
      Logger.log("Error sendWeeklyReminderEmail: Email akun Execute As tidak ditemukan.");
      return {
        status: "error",
        message: "Email akun Execute As / Active User tidak ditemukan."
      };
    }

    // 3. Kumpulkan Data
    const saku = getSakuHarianStatus(now, zone);
    const overBudget = getOverBudgetCategories(now);
    const schedules = getScheduleReminders(now, zone);

    // 4. Bangun Subject Email
    let alertBadges = [];
    if (schedules.gantiOli && schedules.gantiOli.diffDays !== null && schedules.gantiOli.diffDays <= 0) {
      alertBadges.push("Jatuh Tempo Oli");
    }
    if (schedules.tokenListrik && schedules.tokenListrik.diffDays !== null && schedules.tokenListrik.diffDays <= 0) {
      alertBadges.push("Jatuh Tempo Listrik");
    }
    if (overBudget.length > 0) {
      alertBadges.push(overBudget.length + " Kategori Over Budget");
    }

    const prefix = alertBadges.length > 0 ? "⚠️ [" + alertBadges.join(", ") + "] " : "📊 ";
    const subject = prefix + "Financial Weekly Reminder - " + dateFormatted;

    // 5. Bangun Konten Email
    const htmlBody = buildWeeklyReminderHtml({
      saku: saku,
      overBudget: overBudget,
      schedules: schedules,
      dateFormatted: dateFormatted
    });

    const plainText = [
      "FINANCIAL WEEKLY REMINDER - " + dateFormatted,
      "------------------------------------------",
      "KONDISI SAKU HARIAN:",
      "- Saldo Berjalan: " + formatCurrencyIDR(saku.saldo),
      "- Sisa Hari Bulan Ini: " + saku.sisaHari + " hari",
      "- Jatah Saku Harian: " + formatCurrencyIDR(saku.sakuHarian) + " / hari",
      "",
      "JADWAL & JATUH TEMPO:",
      "- Ganti Oli (M27): " + (schedules.gantiOli ? schedules.gantiOli.statusText : "-"),
      "- Token Listrik (I9): " + (schedules.tokenListrik ? schedules.tokenListrik.statusText : "-"),
      "",
      "STATUS BUDGET LAPORAN:",
      overBudget.length > 0
        ? overBudget.map(o => "- " + o.kategori + ": Lebih " + formatCurrencyIDR(o.kelebihan) + " (Usage: " + o.usage.toFixed(1) + "%)").join("\n")
        : "- Seluruh kategori aman dalam batas budget."
    ].join("\n");

    // 6. Kirim Email via GmailApp
    GmailApp.sendEmail(recipient, subject, plainText, {
      htmlBody: htmlBody,
      name: "Finance Assistant"
    });

    // 7. Simpan Flag Tanggal Pengiriman (Anti-Duplikasi)
    props.setProperty("LAST_REMINDER_SENT_DATE", todayStr);
    Logger.log("sendWeeklyReminderEmail: Berhasil dikirim ke " + recipient + " pada " + todayStr);

    return {
      status: "success",
      recipient: recipient,
      date: todayStr,
      subject: subject
    };
  } catch (err) {
    Logger.log("Error sendWeeklyReminderEmail: " + err.toString());
    return {
      status: "error",
      message: err.toString()
    };
  }
}

/**
 * Memasang time-driven trigger untuk menjalankan pengingat setiap hari Jumat pukul 09.00.
 * Otomatis menghapus trigger lama dengan handler yang sama agar tidak duplikat.
 */
function setupWeeklyReminderTrigger() {
  const functionName = "sendWeeklyReminderEmail";
  const triggers = ScriptApp.getProjectTriggers();

  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === functionName) {
      ScriptApp.deleteTrigger(triggers[i]);
      Logger.log("Trigger lama untuk " + functionName + " berhasil dihapus.");
    }
  }

  const newTrigger = ScriptApp.newTrigger(functionName)
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.FRIDAY)
    .atHour(9)
    .create();

  Logger.log("Trigger baru berhasil dibuat: Setiap Jumat pukul 09.00.");
  return {
    status: "success",
    message: "Trigger mingguan berhasil dipasang untuk setiap hari Jumat pukul 09.00.",
    triggerId: newTrigger.getUniqueId()
  };
}

/**
 * Helper untuk pengujian langsung pengiriman email reminder (mengabaikan flag anti-duplikasi).
 */
function testSendWeeklyReminder() {
  Logger.log("Menjalankan test reminder email dengan forceSend = true...");
  return sendWeeklyReminderEmail(true);
}

