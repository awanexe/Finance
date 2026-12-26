    let isInitialLoad = true;
    let masterData = {};
    let myChart;
    let categoryChart;

    const API_PROXY_URL = '/api/proxy';

    /**
     * Helper standar untuk memanggil backend GAS melalui Vercel Serverless Proxy.
     * @param {string} action - Nama action pada router Code.gs
     * @param {object} [payload={}] - Parameter request
     * @param {object} [options={}] - Opsi tambahan ({ timeoutMs, showLoader })
     * @returns {Promise<any>}
     */
    async function callBackend(action, payload = {}, options = {}) {
        const { timeoutMs = 20000, showLoader = false } = options;
        const loaderEl = showLoader ? document.getElementById('content-loader') : null;
        if (loaderEl) loaderEl.classList.remove('hidden');

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
            const response = await fetch(API_PROXY_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action, payload }),
                signal: controller.signal,
            });

            const json = await response.json().catch(() => {
                throw new Error(`Response server tidak valid (HTTP ${response.status})`);
            });

            if (!response.ok || json?.status === 'error') {
                throw new Error(json?.message || `Request gagal (HTTP ${response.status})`);
            }

            return json?.data !== undefined ? json.data : json;
        } catch (err) {
            if (err.name === 'AbortError') {
                throw new Error('Waktu koneksi ke server habis (timeout).');
            }
            throw err;
        } finally {
            clearTimeout(timer);
            if (loaderEl) loaderEl.classList.add('hidden');
        }
    }

    const now = new Date();
    const monthNamesFull = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    function fmt(v) {
        const num = Number(v);
        if (!Number.isFinite(num)) return 'Rp 0';
        return 'Rp ' + Math.round(num).toLocaleString('id-ID');
    }

    function updateDOM(id, val, text, badgeClass) {
        const el = document.getElementById(id);
        if (!el) return;
        if (text !== undefined && text !== null) el.innerText = text;
        if (badgeClass !== undefined) {
            const hasValLarge = el.classList.contains('val-large');
            el.className = badgeClass ? ("badge " + badgeClass) : "badge";
            if (hasValLarge) el.classList.add('val-large');
        }
    }

    function setDisplay(id, value) {
        const el = document.getElementById(id);
        if (el) el.style.display = value;
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function showToast(msg, isError = false) {
        const toast = document.getElementById('toast');
        toast.innerText = msg;
        toast.style.background = isError ? 'var(--danger)' : '#1e293b';
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 3000);
    }

    function formatPercent(value, digits = 1) {
        const numeric = Number(value);
        return Number.isFinite(numeric) ? `${numeric.toFixed(digits)}%` : `${(0).toFixed(digits)}%`;
    }


    function normalizeCategoryKeyClient(value) {
        return String(value || '')
            .trim()
            .toLowerCase()
            .replace(/\s+/g, ' ');
    }

    function normalizeTransactionTypeCode(value) {
        const normalized = String(value || '').trim().toUpperCase();
        if (['INCOME', 'MASUK', 'PENDAPATAN', 'REVENUE', 'PENGHASILAN'].includes(normalized)) return 'income';
        if (['EXPENSE', 'KELUAR', 'PENGELUARAN', 'BELANJA', 'BIAYA'].includes(normalized)) return 'expense';
        // Internal transfer types
        if (normalized === 'IN' || normalized === 'INTERNAL IN') return 'internal-in';
        if (normalized === 'OUT' || normalized === 'INTERNAL OUT') return 'internal-out';
        return normalized.toLowerCase() || '';
    }

    function normalizeTransactionTypeLabel(value) {
        const normalized = String(value || '').trim().toUpperCase();
        if (['INCOME', 'MASUK', 'PENDAPATAN', 'REVENUE', 'PENGHASILAN'].includes(normalized)) return 'Masuk';
        if (['EXPENSE', 'KELUAR', 'PENGELUARAN', 'BELANJA', 'BIAYA'].includes(normalized)) return 'Keluar';
        // Internal transfer types
        if (normalized === 'IN' || normalized === 'INTERNAL IN') return 'Internal In';
        if (normalized === 'OUT' || normalized === 'INTERNAL OUT') return 'Internal Out';
        return String(value || '');
    }

    function parseQuickTransactionPreview(value) {
        const parts = value.split(',').map(part => part.trim());
        const nominal = Number((parts[2] || '').replace(/[^\d]/g, ''));

        return {
            description: parts[0] || 'Transaksi',
            category: parts[1] || 'Tanpa kategori',
            nominal: Number.isFinite(nominal) && nominal > 0 ? fmt(nominal) : null
        };
    }

    function setSaveStatus(type, title, detail = '') {
        const status = document.getElementById('save-status');
        if (!status) return;

        const iconByType = {
            saving: 'sync',
            success: 'check_circle',
            error: 'error'
        };

        status.className = `save-status ${type}`;
        status.innerHTML = `
                <span class="material-icons-round save-status-icon" aria-hidden="true">${iconByType[type] || 'info'}</span>
                <span>
                    <strong>${escapeHtml(title)}</strong>
                    ${detail ? `<small>${escapeHtml(detail)}</small>` : ''}
                </span>
            `;
    }

    function clearSaveStatus() {
        const status = document.getElementById('save-status');
        if (!status) return;

        status.className = 'save-status';
        status.innerHTML = '';
    }

    function renderBudgetRealization(rows, bodyId, emptyId) {
        const body = document.getElementById(bodyId);
        if (!body) return;

        const validRows = Array.isArray(rows)
            ? rows.filter(item => (Number(item.actual) || 0) > 0)
            : [];

        validRows.sort((a, b) => (Number(b.actual) || 0) - (Number(a.actual) || 0));

        if (validRows.length === 0) {
            body.innerHTML = '';
            setDisplay(emptyId, 'block');
            return;
        }

        body.innerHTML = validRows.map(item => {
            const budget = Number(item.budget) || 0;
            const actual = Number(item.actual) || 0;
            const ratio = item.ratio;

            const usage = budget > 0 ? (actual / budget) * 100 : 0;
            const usageClass = usage > 100 ? 'over' : (usage > 90 ? 'warning' : 'safe');
            let rowStyle = '';
            if (usage > 100) {
                rowStyle = 'style="background-color: rgba(220, 38, 38, 0.18);"';  /* merah bold */
            }

            const sisa = budget - actual;
            const sisaColor = sisa >= 0 ? 'color: var(--success, #10b981); font-weight: 600;' : 'color: var(--danger, #ef4444); font-weight: 600;';
            const sisaLabel = sisa >= 0 ? fmt(sisa) : fmt(Math.abs(sisa));
            const sisaPrefix = sisa < 0 ? '− ' : '';

            return `
                    <tr ${rowStyle}>
                        <td class="budget-col-name">${escapeHtml(item.keterangan || 'Lainnya').toUpperCase()}</td>
                        <td class="budget-col-money">${fmt(actual)}</td>
                        <td class="budget-col-percent">${formatPercent(ratio, 2)}</td>
                        <td class="budget-col-money" style="${sisaColor}">${sisaPrefix}${sisaLabel}</td>
                        <td class="budget-col-percent">
                            <span class="usage-pill ${usageClass}">${formatPercent(usage)}</span>
                        </td>
                    </tr>
                `;
        }).join('');

        setDisplay(emptyId, 'none');
    }

    function renderMonthlyBudgetRealization(rows) {
        renderBudgetRealization(rows, 'reportBudgetRealizationBody', 'reportBudgetRealizationEmpty');
    }



    // Distinct color palette for stacked segments
    const BUDGET_SEGMENT_COLORS = [
        '#4361ee', '#f72585', '#4cc9f0', '#f59e0b', '#10b981',
        '#8b5cf6', '#ef4444', '#06b6d4', '#84cc16', '#f97316',
        '#ec4899', '#14b8a6'
    ];

    function renderBudgetCategoryCards(items, containerId, emptyId) {
        const container = document.getElementById(containerId);
        const emptyEl = document.getElementById(emptyId);
        if (!container) return;

        const validItems = Array.isArray(items) ? items.filter(item => (Number(item.budget) || 0) > 0) : [];
        validItems.sort((a, b) => (Number(b.budget) || 0) - (Number(a.budget) || 0));

        if (validItems.length === 0) {
            container.innerHTML = '';
            if (emptyEl) emptyEl.style.display = 'block';
            return;
        }
        if (emptyEl) emptyEl.style.display = 'none';

        const totalBudget = validItems.reduce((sum, item) => sum + (Number(item.budget) || 0), 0);

        // Calculate percentages, normalise so they always sum to exactly 100
        const pcts = validItems.map(item => totalBudget > 0 ? (Number(item.budget) / totalBudget) * 100 : 0);
        const sumPcts = pcts.reduce((a, b) => a + b, 0);
        const normPcts = pcts.map(p => sumPcts > 0 ? (p / sumPcts) * 100 : 0);

        // Build stacked progress bar segments
        const segmentsHtml = validItems.map((item, i) => {
            const color = BUDGET_SEGMENT_COLORS[i % BUDGET_SEGMENT_COLORS.length];
            const pct = normPcts[i];
            const label = `${escapeHtml(item.keterangan || item.category || 'Lainnya')}: ${pct.toFixed(1)}%`;
            // First segment gets left rounding, last gets right rounding
            const isFirst = i === 0;
            const isLast = i === validItems.length - 1;
            const radius = isFirst && isLast ? '100px'
                : isFirst ? '100px 0 0 100px'
                    : isLast ? '0 100px 100px 0'
                        : '0';
            return `<div class="stacked-segment"
                    style="width:${pct}%; background:${color}; border-radius:${radius}; min-width:${pct > 0 ? '3px' : '0'};"
                    data-label="${label}"
                    title="${label}"></div>`;
        }).join('');

        // Build horizontal centered legend — name + pct only
        const legendItemsHtml = validItems.map((item, i) => {
            const color = BUDGET_SEGMENT_COLORS[i % BUDGET_SEGMENT_COLORS.length];
            const pct = normPcts[i];
            return `
                    <div style="display:flex; flex-direction:column; align-items:center; gap:3px; padding:6px 10px;">
                        <div style="display:flex; align-items:center; gap:5px;">
                            <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${color}; flex-shrink:0;"></span>
                            <span style="font-size:11px; font-weight:700; color:var(--text);">${escapeHtml(item.keterangan || item.category || 'Lainnya')}</span>

                        </div>
                        <span style="font-size:12px; font-weight:800; color:${color};">${pct.toFixed(1)}%</span>
                    </div>`;
        }).join('');

        container.innerHTML = `
                <div style="height:12px; display:flex; width:100%; background:var(--border); border-radius:100px; overflow:hidden; margin-bottom:16px; box-shadow:inset 0 1px 3px rgba(0,0,0,0.1);">
                    ${segmentsHtml}
                </div>
                <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:0; margin-top:4px;">
                    ${legendItemsHtml}
                </div>
            `;

    }

    document.addEventListener('DOMContentLoaded', () => {
        initApp();
        fetchData();
    });

    function initApp() {
        console.log("Initializing App...");

        // --- THEME LOGIC ---
        function getCssVar(name) {
            return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        }

        window.getThemeColors = function () {
            return {
                text: getCssVar('--text-variant'),
                grid: getCssVar('--border'),
                primary: getCssVar('--primary'),
                primaryLight: getCssVar('--primary-light'),
                danger: getCssVar('--danger'),
                dangerLight: getCssVar('--danger-light'),
                warning: getCssVar('--warning'),
                warningLight: getCssVar('--warning-light')
            };
        }

        window.updateAllChartsTheme = function () {
            const colors = window.getThemeColors();
            const updateChartObj = (chart) => {
                if (!chart) return;

                // Update scale colors
                if (chart.options.scales) {
                    if (chart.options.scales.x) {
                        if (!chart.options.scales.x.ticks) chart.options.scales.x.ticks = {};
                        chart.options.scales.x.ticks.color = colors.text;
                        if (chart.options.scales.x.grid) chart.options.scales.x.grid.color = colors.grid;
                    }
                    if (chart.options.scales.y) {
                        if (!chart.options.scales.y.ticks) chart.options.scales.y.ticks = {};
                        chart.options.scales.y.ticks.color = colors.text;
                        if (chart.options.scales.y.grid) chart.options.scales.y.grid.color = colors.grid;
                    }
                }

                // Update legend label colors
                if (chart.options.plugins && chart.options.plugins.legend && chart.options.plugins.legend.labels) {
                    chart.options.plugins.legend.labels.color = colors.text;
                    chart.options.plugins.legend.labels.font = { family: 'Outfit', weight: '500' };
                }

                // Update dataset colors if they use dynamic theme colors
                if (chart.data.datasets && chart.data.datasets.length > 0) {
                    chart.data.datasets.forEach(ds => {
                        if (ds.label === 'Masuk' || ds.label === 'Saku Harian') {
                            ds.borderColor = colors.primary;
                            ds.backgroundColor = colors.primaryLight;
                        } else if (ds.label === 'Keluar' || ds.label === 'Pengeluaran Harian') {
                            ds.borderColor = colors.danger;
                            ds.backgroundColor = colors.dangerLight;
                        } else if (ds.label === 'Total Transaksi') {
                            ds.backgroundColor = colors.primary;
                        } else if (chart === window.annualCategoryTrendChart) {
                            ds.borderColor = colors.danger;
                            const ctx = chart.ctx;
                            const g = ctx.createLinearGradient(0, 0, 0, 300);
                            g.addColorStop(0, colors.dangerLight || 'rgba(239, 68, 68, 0.2)');
                            g.addColorStop(1, 'rgba(239, 68, 68, 0)');
                            ds.backgroundColor = g;
                            ds.pointBackgroundColor = colors.danger;
                        } else if (chart === window.annualIncomeTrendChart) {
                            if (ds.label === 'Gaji') {
                                ds.borderColor = colors.primary;
                                ds.pointBackgroundColor = colors.primary;
                                ds.backgroundColor = colors.primaryLight;
                            } else if (ds.label === 'TPP') {
                                ds.borderColor = colors.warning;
                                ds.pointBackgroundColor = colors.warning;
                                ds.backgroundColor = colors.warningLight;
                            } else if (ds.label === 'Bonus') {
                                const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
                                const bonusColor = isDark ? '#818CF8' : '#6366F1';
                                ds.borderColor = bonusColor;
                                ds.pointBackgroundColor = bonusColor;
                                ds.backgroundColor = isDark ? 'rgba(129, 140, 248, 0.15)' : 'rgba(99, 102, 241, 0.1)';
                            }
                        } else if (chart === window.monthlyWeeklyExpenseChart) {
                            if (ds.label === 'Rata-rata') {
                                ds.borderColor = colors.warning || '#F59E0B';
                                ds.pointBackgroundColor = colors.warning || '#F59E0B';
                            } else {
                                ds.borderColor = colors.danger;
                                const ctx = chart.ctx;
                                const g = ctx.createLinearGradient(0, 0, 0, 280);
                                g.addColorStop(0, colors.dangerLight || 'rgba(239, 68, 68, 0.2)');
                                g.addColorStop(1, 'rgba(239, 68, 68, 0)');
                                ds.backgroundColor = g;
                                ds.pointBackgroundColor = colors.danger;
                            }
                        }
                    });
                }

                chart.update();
            };
            updateChartObj(myChart);
            updateChartObj(window.annualFreqChartObj);
            updateChartObj(window.annualChartObj);
            updateChartObj(window.laporanChartObj);
            updateChartObj(window.annualCategoryTrendChart);
            updateChartObj(window.annualIncomeTrendChart);
            updateChartObj(window.monthlyWeeklyExpenseChart);
        }

        const savedTheme = localStorage.getItem('theme') || 'light';
        document.documentElement.setAttribute('data-theme', savedTheme);
        setTimeout(() => { window.updateAllChartsTheme(); }, 100);

        function toggleTheme() {
            const currentTheme = document.documentElement.getAttribute('data-theme');
            const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', newTheme);
            localStorage.setItem('theme', newTheme);
            setTimeout(() => { window.updateAllChartsTheme(); }, 50);
        }

        ['theme-toggle', 'btn-sidebar-theme', 'mobile-theme-toggle', 'mobile-logo'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('click', toggleTheme);
        });

        // --- DELETE BUTTON EVENT DELEGATION ---
        const tblBody = document.getElementById('tbl-body');
        if (tblBody) {
            tblBody.addEventListener('click', (e) => {
                const btn = e.target.closest('.delete-btn');
                if (!btn) return;
                const rowIdx = btn.getAttribute('data-row');
                const tr = btn.closest('tr');
                const cells = tr ? tr.querySelectorAll('td') : [];
                openDeleteConfirmModal({
                    row: rowIdx,
                    triggerBtn: btn,
                    date: cells[0] ? cells[0].textContent.trim() : '-',
                    type: cells[1] ? cells[1].textContent.trim() : '-',
                    desc: cells[2] ? cells[2].textContent.trim() : '-',
                    cat: cells[3] ? cells[3].textContent.trim() : '-',
                    nom: cells[4] ? cells[4].textContent.trim() : 'Rp 0'
                });
            });
        }
        initDeleteConfirmModal();

        const selM = document.getElementById('selMonth');
        const selY = document.getElementById('selYear');

        const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
        selM.innerHTML = months.map((m, i) => `<option value="${i}">${m}</option>`).join('');

        selY.innerHTML = `<option value="${now.getFullYear()}">${now.getFullYear()}</option>`;

        selM.value = now.getMonth();
        selY.value = now.getFullYear();

        buildMonthPopover();
        initQuickInputSubmit();

        // --- SIDEBAR AUTO-HIDE CONTROLLER ---
        let sidebarHideTimeout = null;

        function isSidebarPinned() {
            const layout = document.querySelector('.app-layout');
            return layout ? layout.classList.contains('sidebar-pinned') : false;
        }

        window.showSidebar = function () {
            clearTimeout(sidebarHideTimeout);
            const sidebar = document.getElementById('app-sidebar');
            const layout = document.querySelector('.app-layout');
            if (sidebar) sidebar.classList.add('visible');
            if (layout) layout.classList.add('sidebar-open');
        };

        window.scheduleHideSidebar = function (delay = 350) {
            if (isSidebarPinned()) return;
            const popover = document.getElementById('month-popover');
            if (popover && popover.classList.contains('open')) return;

            clearTimeout(sidebarHideTimeout);
            sidebarHideTimeout = setTimeout(() => {
                const sidebar = document.getElementById('app-sidebar');
                const layout = document.querySelector('.app-layout');
                if (sidebar) sidebar.classList.remove('visible');
                if (layout) layout.classList.remove('sidebar-open');
            }, delay);
        };

        window.hideSidebarImmediately = function () {
            if (isSidebarPinned()) return;
            clearTimeout(sidebarHideTimeout);
            const sidebar = document.getElementById('app-sidebar');
            const layout = document.querySelector('.app-layout');
            if (sidebar) sidebar.classList.remove('visible');
            if (layout) layout.classList.remove('sidebar-open');
        };

        const sidebarEl = document.getElementById('app-sidebar');
        const sensorEl = document.getElementById('sidebar-hover-sensor');
        const triggerBtn = document.getElementById('sidebar-trigger-btn');
        const pinBtn = document.getElementById('sidebar-pin-btn');

        if (sensorEl) {
            sensorEl.addEventListener('mouseenter', window.showSidebar);
        }

        if (triggerBtn) {
            triggerBtn.addEventListener('mouseenter', window.showSidebar);
            triggerBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                window.showSidebar();
            });
        }

        if (sidebarEl) {
            sidebarEl.addEventListener('mouseenter', window.showSidebar);
            sidebarEl.addEventListener('mouseleave', () => window.scheduleHideSidebar(350));
        }

        // Pin toggle handling
        if (pinBtn) {
            pinBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const layout = document.querySelector('.app-layout');
                if (!layout) return;
                const isPinned = layout.classList.toggle('sidebar-pinned');
                pinBtn.classList.toggle('pinned', isPinned);
                pinBtn.title = isPinned ? "Lepaskan Pin (Aktifkan Auto-Hide)" : "Sematkan / Kunci Sidebar";
                localStorage.setItem('sidebar-pinned', isPinned ? 'true' : 'false');
                if (!isPinned) {
                    window.scheduleHideSidebar(300);
                } else {
                    window.showSidebar();
                }
            });

            // Restore pin state from localStorage
            if (localStorage.getItem('sidebar-pinned') === 'true') {
                const layout = document.querySelector('.app-layout');
                if (layout) layout.classList.add('sidebar-pinned');
                pinBtn.classList.add('pinned');
                pinBtn.title = "Lepaskan Pin (Aktifkan Auto-Hide)";
                window.showSidebar();
            }
        }

        // Auto-hide when clicking anywhere outside
        document.addEventListener('click', (e) => {
            if (isSidebarPinned()) return;
            const sidebar = document.getElementById('app-sidebar');
            const trigger = document.getElementById('sidebar-trigger-btn');
            const sensor = document.getElementById('sidebar-hover-sensor');
            if (sidebar && !sidebar.contains(e.target) &&
                (!trigger || !trigger.contains(e.target)) &&
                (!sensor || !sensor.contains(e.target))) {
                window.hideSidebarImmediately();
            }
        });

        // Mobile drawer handlers
        const mobileToggleBtn = document.getElementById('mobile-menu-toggle');
        const sidebarCloseBtn = document.getElementById('sidebar-close-btn');
        const sidebarBackdrop = document.getElementById('sidebar-backdrop');

        function openMobileSidebar() {
            if (sidebarEl) sidebarEl.classList.add('open');
            if (sidebarBackdrop) sidebarBackdrop.classList.add('open');
        }

        function closeMobileSidebar() {
            if (sidebarEl) sidebarEl.classList.remove('open');
            if (sidebarBackdrop) sidebarBackdrop.classList.remove('open');
            window.hideSidebarImmediately();
        }

        if (mobileToggleBtn) mobileToggleBtn.addEventListener('click', openMobileSidebar);
        if (sidebarCloseBtn) sidebarCloseBtn.addEventListener('click', closeMobileSidebar);
        if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', closeMobileSidebar);

        // Attach navigation handlers programmatically
        const navDash = document.getElementById('nav-dashboard');
        const navLaporan = document.getElementById('nav-laporan');
        const navAnnual = document.getElementById('nav-annual-report');
        if (navDash) navDash.addEventListener('click', () => switchView('dashboard'));
        if (navLaporan) navLaporan.addEventListener('click', () => switchView('laporan'));
        if (navAnnual) navAnnual.addEventListener('click', () => switchView('annual-report'));
        updateNavSpotlight(document.querySelector('.header-nav-item.active'));

        const btnMonthEl = document.getElementById('btn-month');
        if (btnMonthEl) btnMonthEl.addEventListener('click', toggleMonthPopover);

        const openSheetBtn = document.getElementById('btn-open-spreadsheet');
        if (openSheetBtn) openSheetBtn.addEventListener('click', openSpreadsheet);

        const headerPeriodPill = document.getElementById('header-period-pill');
        if (headerPeriodPill) {
            headerPeriodPill.addEventListener('click', () => {
                toggleMonthPopover();
            });
        }

        document.addEventListener('click', (e) => {
            const popover = document.getElementById('month-popover');
            const pill = document.getElementById('header-period-pill');
            const btn = document.getElementById('btn-month');
            if (popover && !popover.contains(e.target) &&
                (!pill || !pill.contains(e.target)) &&
                (!btn || !btn.contains(e.target))) {
                popover.classList.remove('open');
            }
        });

        const popoverEl = document.getElementById('month-popover');
        if (popoverEl) {
            popoverEl.addEventListener('click', (e) => {
                const opt = e.target.closest('.popover-opt');
                if (opt) {
                    if (opt.dataset.year !== undefined) {
                        selectYear(opt.dataset.year);
                    } else if (opt.dataset.month !== undefined) {
                        selectMonth(opt.dataset.month);
                    }
                }
            });
        }

        updateHeaderPeriod();
    }

    // ── Navbar Spotlight Interaction ──
    function updateNavSpotlight(activeBtn) {
        const nav = document.querySelector('.header-nav');
        if (!nav || !activeBtn || activeBtn.offsetWidth === 0) return;
        const x = activeBtn.offsetLeft + activeBtn.offsetWidth / 2;
        nav.style.setProperty('--spot-x', `${x}px`);
    }

    // ── Dynamic Multi-Field Comma-Separated Transaction Quick Input ──
    function createQuickRowElement(indexLabel) {
        const row = document.createElement('div');
        row.className = 'quick-row';

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'multi-input quick-row-input';
        input.placeholder = 'Contoh: Kopi, Konsumsi, 25000 (Shift + Enter untuk baris baru)';
        input.autocomplete = 'off';
        input.setAttribute('aria-label', `Transaksi ${indexLabel}`);
        bindQuickRowInput(input);

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn-remove-row';
        removeBtn.title = 'Hapus baris';
        removeBtn.setAttribute('aria-label', 'Hapus baris');
        removeBtn.innerHTML = '<span class="material-icons-round" style="font-size:18px;">close</span>';
        removeBtn.addEventListener('click', () => {
            const container = document.getElementById('quick-multi-container');
            if (!container) return;
            const rows = container.querySelectorAll('.quick-row');
            if (rows.length <= 1) {
                input.value = '';
                row.classList.remove('has-error');
                input.focus();
                return;
            }
            const prevInput = row.previousElementSibling?.querySelector('.quick-row-input');
            row.remove();
            if (prevInput) prevInput.focus();
        });

        row.appendChild(input);
        row.appendChild(removeBtn);
        return { row, input };
    }

    function createSeparateQuickRowElement(indexLabel) {
        const row = document.createElement('div');
        row.className = 'quick-row quick-row-separate';

        const grid = document.createElement('div');
        grid.className = 'quick-fields-grid';

        const descInput = document.createElement('input');
        descInput.type = 'text';
        descInput.className = 'quick-field-input quick-field-desc';
        descInput.placeholder = 'Deskripsi (mis. Kopi)';
        descInput.autocomplete = 'off';
        descInput.setAttribute('aria-label', `Deskripsi Transaksi ${indexLabel}`);

        const catInput = document.createElement('input');
        catInput.type = 'text';
        catInput.className = 'quick-field-input quick-field-cat';
        catInput.placeholder = 'Kategori (mis. Konsumsi)';
        catInput.autocomplete = 'off';
        catInput.setAttribute('aria-label', `Kategori Transaksi ${indexLabel}`);

        const nomInput = document.createElement('input');
        nomInput.type = 'number';
        nomInput.className = 'quick-field-input quick-field-nom';
        nomInput.placeholder = 'Nominal (mis. 25000)';
        nomInput.min = '1';
        nomInput.step = 'any';
        nomInput.inputMode = 'numeric';
        nomInput.setAttribute('aria-label', `Nominal Transaksi ${indexLabel}`);

        [descInput, catInput, nomInput].forEach((fieldEl) => {
            fieldEl.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && e.shiftKey) {
                    e.preventDefault();
                    addSeparateQuickRow(row);
                    return;
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    saveQuickAll();
                }
            });
            fieldEl.addEventListener('input', () => {
                fieldEl.classList.remove('has-error');
                if (![descInput, catInput, nomInput].some(f => f.classList.contains('has-error'))) {
                    row.classList.remove('has-error');
                }
            });
        });

        grid.appendChild(descInput);
        grid.appendChild(catInput);
        grid.appendChild(nomInput);

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn-remove-row';
        removeBtn.title = 'Hapus baris';
        removeBtn.setAttribute('aria-label', 'Hapus baris');
        removeBtn.innerHTML = '<span class="material-icons-round" style="font-size:18px;">close</span>';
        removeBtn.addEventListener('click', () => {
            const prevFocus = row.previousElementSibling?.querySelector('.quick-field-desc, .quick-row-input');
            row.remove();
            if (prevFocus) prevFocus.focus();
        });

        row.appendChild(grid);
        row.appendChild(removeBtn);
        return { row, firstInput: descInput };
    }

    function addSeparateQuickRow(afterRow = null) {
        const container = document.getElementById('quick-multi-container');
        if (!container) return;
        const nextIndex = container.querySelectorAll('.quick-row').length + 1;
        const { row, firstInput } = createSeparateQuickRowElement(nextIndex);
        if (afterRow && afterRow.parentNode === container) {
            afterRow.insertAdjacentElement('afterend', row);
        } else {
            container.appendChild(row);
        }
        firstInput.focus();
    }

    function addQuickRowAfter(currentInput) {
        const container = document.getElementById('quick-multi-container');
        if (!container) return;
        const nextIndex = container.querySelectorAll('.quick-row').length + 1;
        const { row, input } = createQuickRowElement(nextIndex);
        const currentRow = currentInput ? currentInput.closest('.quick-row') : null;
        if (currentRow && currentRow.parentNode === container) {
            currentRow.insertAdjacentElement('afterend', row);
        } else {
            container.appendChild(row);
        }
        input.focus();
    }

    function handleQuickRowKeydown(e) {
        if (e.key === 'Enter' && e.shiftKey) {
            e.preventDefault();
            addQuickRowAfter(e.currentTarget);
            return;
        }
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            saveQuickAll();
        }
    }

    function bindQuickRowInput(inputEl) {
        if (!inputEl || inputEl.dataset.bound === 'true') return;
        inputEl.addEventListener('keydown', handleQuickRowKeydown);
        inputEl.addEventListener('input', () => {
            inputEl.closest('.quick-row')?.classList.remove('has-error');
        });
        inputEl.dataset.bound = 'true';
    }

    function initQuickInputSubmit() {
        const container = document.getElementById('quick-multi-container');
        const addBtn = document.getElementById('btn-add-quick-row');
        const saveBtn = document.getElementById('btn-save-quick');

        if (container) {
            container.querySelectorAll('.quick-row-input').forEach(bindQuickRowInput);
        }

        // Add row button (+ Tambah Transaksi) — appends separate (Deskripsi, Kategori, Nominal) form row
        if (addBtn && addBtn.dataset.clickBound !== 'true') {
            addBtn.addEventListener('click', (e) => {
                e.preventDefault();
                addSeparateQuickRow();
            });
            addBtn.dataset.clickBound = 'true';
        }

        // Save button
        if (saveBtn && saveBtn.dataset.clickBound !== 'true') {
            saveBtn.addEventListener('click', (e) => {
                e.preventDefault();
                saveQuickAll();
            });
            saveBtn.dataset.clickBound = 'true';
        }
    }

    function buildMonthPopover() {
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        const selM = document.getElementById('selMonth');
        const selY = document.getElementById('selYear');
        const currentM = selM ? String(selM.value) : '';
        const currentY = selY ? String(selY.value) : '';
        const popover = document.getElementById('month-popover');
        if (!popover) return;

        const availableYears = selY ? Array.from(selY.options).map(opt => opt.value) : [String(new Date().getFullYear())];

        // Build DOM nodes programmatically and attach dataset for delegated events
        popover.innerHTML = '';
        const labelY = document.createElement('div');
        labelY.className = 'popover-section-label';
        labelY.innerText = 'Tahun';
        popover.appendChild(labelY);

        const yearGrid = document.createElement('div');
        yearGrid.className = 'year-grid';
        availableYears.forEach(y => {
            const btn = document.createElement('button');
            btn.className = 'popover-opt' + (y === currentY ? ' active' : '');
            btn.dataset.year = String(y);
            btn.innerText = y;
            yearGrid.appendChild(btn);
        });
        popover.appendChild(yearGrid);

        const labelM = document.createElement('div');
        labelM.className = 'popover-section-label';
        labelM.style.marginTop = '8px';
        labelM.innerText = 'Bulan';
        popover.appendChild(labelM);

        const monthGrid = document.createElement('div');
        monthGrid.className = 'month-grid';
        months.forEach((mName, i) => {
            const btn = document.createElement('button');
            btn.className = 'popover-opt' + (String(i) === currentM ? ' active' : '');
            btn.dataset.month = String(i);
            btn.innerText = mName;
            monthGrid.appendChild(btn);
        });
        popover.appendChild(monthGrid);
    }

    function updateHeaderPeriod() {
        const selM = document.getElementById('selMonth');
        const selY = document.getElementById('selYear');
        const labelEl = document.getElementById('header-period-label');
        if (!labelEl) return;
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        const mIdx = selM ? parseInt(selM.value, 10) : new Date().getMonth();
        const yVal = selY ? (selY.value || new Date().getFullYear()) : new Date().getFullYear();
        labelEl.innerText = (months[mIdx] || 'Periode') + ' ' + yVal;
    }

    function selectYear(y) {
        document.getElementById('selYear').value = y;
        buildMonthPopover(); // refresh active state
        updateHeaderPeriod();
        refreshData();
    }

    function toggleMonthPopover() {
        const popover = document.getElementById('month-popover');
        if (!popover) return;
        buildMonthPopover(); // refresh active state
        popover.classList.toggle('open');
    }

    function selectMonth(idx) {
        document.getElementById('selMonth').value = idx;
        document.getElementById('month-popover').classList.remove('open');

        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        const btn = document.getElementById('btn-month');
        if (btn) {
            btn.innerHTML = '<span class="material-icons-round">calendar_month</span><span class="nav-text" id="btn-month-label">' + (months[idx] || 'Pilih Periode') + '</span>';
            btn.title = "Pilih Bulan (" + (months[idx] || '') + ")";
        }

        updateHeaderPeriod();
        refreshData();
    }

    function onMonthSelectChange() {
        refreshData();
    }

    // Active view tracker
    let currentView = 'dashboard';

    function switchView(view) {
        const viewMap = {
            'dashboard': { id: 'dashboard-view', navId: 'nav-dashboard', title: 'Dashboard' },
            'laporan': { id: 'laporan-view', navId: 'nav-laporan', title: 'Laporan Bulanan' },
            'annual-report': { id: 'annual-report-view', navId: 'nav-annual-report', title: 'Laporan Tahunan' }
        };

        const target = viewMap[view] || { id: view + '-view', navId: 'nav-' + view, title: 'Dashboard' };
        const targetEl = document.getElementById(target.id);
        if (!targetEl) return;

        // Hide all view sections, show only the target via .active class (preserving CSS flex/grid layout)
        Object.values(viewMap).forEach(v => {
            const el = document.getElementById(v.id);
            if (el) {
                el.style.removeProperty('display');
                el.classList.remove('active');
            }
        });
        targetEl.style.removeProperty('display');
        targetEl.classList.add('active');
        currentView = view;

        // Scroll to top of page on view switch
        window.scrollTo({ top: 0, behavior: 'smooth' });

        // Close mobile drawer if open
        const sidebarEl = document.getElementById('app-sidebar');
        const sidebarBackdrop = document.getElementById('sidebar-backdrop');
        if (sidebarEl) sidebarEl.classList.remove('open');
        if (sidebarBackdrop) sidebarBackdrop.classList.remove('open');

        // Auto-hide sidebar if unpinned
        if (typeof window.hideSidebarImmediately === 'function') {
            window.hideSidebarImmediately();
        }

        // Update active nav state
        ['nav-dashboard', 'nav-laporan', 'nav-annual-report'].forEach(id => {
            const btn = document.getElementById(id);
            if (btn) btn.classList.toggle('active', id === target.navId);
        });
        updateNavSpotlight(document.getElementById(target.navId), false);

        const appTitleEl = document.getElementById('app-title');
        if (appTitleEl && target.title) {
            appTitleEl.innerText = target.title;
        }

        // Render report on demand only when switched to that view
        if (view === 'laporan') renderReport('laporan', false);
        if (view === 'annual-report') renderReport('annual-report', true);
    }

    async function fetchData() {
        if (isInitialLoad) {
            const loader = document.getElementById('initial-loader');
            if (loader) loader.classList.remove('hidden');
        } else {
            const cLoader = document.getElementById('content-loader');
            if (cLoader) cLoader.classList.remove('hidden');
        }

        const m = document.getElementById('selMonth').value;
        const y = document.getElementById('selYear').value;

        try {
            const res = await callBackend('getDashboardData', { month: m, year: y }, { timeoutMs: 15000 });
            console.log("Data received from API:", res);
            if (res && res.error) {
                showToast("Server: " + res.error, true);
            } else {
                handleDataSuccess(res);
            }
        } catch (err) {
            console.error("API Execution Error:", err);
            showToast("Gagal memuat data: " + err.message, true);
            if (isInitialLoad) {
                const initLoader = document.getElementById('initial-loader');
                if (initLoader) initLoader.style.display = 'none';
                isInitialLoad = false;
                document.querySelectorAll('.view-section:not(#error-view)').forEach(v => {
                    v.style.removeProperty('display');
                    v.classList.remove('active');
                });
                const errorView = document.getElementById('error-view');
                if (errorView) {
                    errorView.style.removeProperty('display');
                    errorView.classList.add('active');
                }
            } else {
                const cLoader = document.getElementById('content-loader');
                if (cLoader) cLoader.classList.add('hidden');
            }
        }
    }

    function refreshData() {
        fetchData();
    }

    function handleDataSuccess(res) {
        console.log("Processing success data...");
        try {
            if (!res || !res.summary || !res.monthlyChart) {
                console.error("Invalid data structure received:", res);
                showToast("Data dari server tidak lengkap.", true);
                return;
            }

            // ===== DEFAULT VALUES =====
            res.annualMonthlyFrequency = res.annualMonthlyFrequency || [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
            res.budgetLimits = res.budgetLimits || {};
            res.initialBalance = Number(res.initialBalance) || 0;
            res.monthlyCategoryTotals = res.monthlyCategoryTotals || {};
            res.monthlyCategoryRealization = res.monthlyCategoryRealization || {};
            res.monthlyBudgetRealization = res.monthlyBudgetRealization || [];
            res.monthlyBudgetPribadi = res.monthlyBudgetPribadi || [];
            res.monthlyBudgetRumah = res.monthlyBudgetRumah || [];
            res.monthlyAnalysis = res.monthlyAnalysis || { needs: 0, wants: 0, savings: 0, hasInvestment: false };
            // YTD (Annual)
            res.ytdSummary = res.ytdSummary || { in: 0, out: 0 };
            res.ytdRatios = res.ytdRatios || { pribadi: 0, rumah: 0 };
            res.ytdAnalysis = res.ytdAnalysis || { needs: 0, wants: 0, savings: 0, hasInvestment: false };
            res.ytdCategoryRealization = res.ytdCategoryRealization || {};
            res.ytdCategoryTotals = res.ytdCategoryTotals || {};
            res.ytdBudgetRealization = res.ytdBudgetRealization || [];
            res.ytdBudgetPribadi = res.ytdBudgetPribadi || [];
            res.ytdBudgetRumah = res.ytdBudgetRumah || [];
            res.ytdTopExpenses = res.ytdTopExpenses || {};
            res.ytdMonthlyFrequency = res.ytdMonthlyFrequency || [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
            res.totalInvestasi = Number(res.totalInvestasi) || 0;
            res.budgetBulanan = Number(res.budgetBulanan) || 0;
            res.annualBudgetSummary = res.annualBudgetSummary || { rasioActual: 0, rasioBudget: 0, rumahActual: 0, rumahBudget: 0, pribadiActual: 0, pribadiBudget: 0 };
            res.annualTotalAset = Number(res.annualTotalAset) || 0;
            res.investasiPortofolio = res.investasiPortofolio || { asset: 0, dana: 0, modal: 0, trading: 0, emas: 0 };
            // ===== END DEFAULT VALUES =====

            const mVal = document.getElementById('selMonth').value;
            const mIdx = parseInt(mVal);
            const yVal = parseInt(document.getElementById('selYear').value);

            let totalYtdIn = 0;
            let totalYtdOut = 0;
            for (let i = 0; i <= mIdx; i++) {
                totalYtdIn += res.monthlyChart[i].in;
                totalYtdOut += res.monthlyChart[i].out;
            }

            let divisor = mIdx + 1;
            if (yVal === now.getFullYear() && divisor > (now.getMonth() + 1)) {
                divisor = now.getMonth() + 1;
            }

            const avgYtdIn = totalYtdIn / (divisor || 1);
            const avgYtdOut = totalYtdOut / (divisor || 1);
            const avgYtdBal = avgYtdIn - avgYtdOut;

            updateDOM('txtAvgInMtd', avgYtdIn, fmt(avgYtdIn));
            updateDOM('txtAvgOutMtd', avgYtdOut, fmt(avgYtdOut));
            updateDOM('txtAvgBalMtd', avgYtdBal, fmt(avgYtdBal));

            document.getElementById('btn-total-trx').title = "Jumlah total transaksi di tabel riwayat bulan ini";
            document.getElementById('btn-avg-trx').title = "Rata-rata nominal per transaksi bulan ini";

            const currentBal = res.summary.in - res.summary.out - (Number(res.summary.internalIn) || 0) + (Number(res.summary.internalOut) || 0);
            const totalBal = res.initialBalance + currentBal;

            updateDOM('txtIn', res.summary.in, fmt(res.summary.in));
            updateDOM('txtOut', res.summary.out, fmt(res.summary.out));
            updateDOM('txtBal', totalBal, fmt(totalBal));

            let remain;

            const m = mIdx;
            const y = parseInt(document.getElementById('selYear').value);
            if (m === now.getMonth() && y === now.getFullYear()) {
                const lastDay = new Date(y, m + 1, 0).getDate();
                remain = lastDay - now.getDate() + 1;
            } else {
                remain = new Date(y, m + 1, 0).getDate();
            }
            const dailyVal = totalBal > 0 ? totalBal / remain : 0;
            updateDOM('txtDaily', dailyVal, fmt(dailyVal));

            const body = document.getElementById("tbl-body");
            body.innerHTML = res.history.map(row => {
                const typeCode = normalizeTransactionTypeCode(row[1]);
                const typeLabel = normalizeTransactionTypeLabel(row[1]) || 'Keluar';
                let badgeClass;
                if (typeCode === 'income') {
                    badgeClass = 'bg-in';
                } else if (typeCode === 'expense') {
                    badgeClass = 'bg-out';
                } else if (typeCode === 'internal-in') {
                    badgeClass = 'bg-internal-in';
                } else if (typeCode === 'internal-out') {
                    badgeClass = 'bg-internal-out';
                } else {
                    badgeClass = 'bg-out';
                }
                return `
                <tr>
                    <td>${escapeHtml(row[0])}</td>
                    <td><span class="badge ${badgeClass}">${escapeHtml(typeLabel)}</span></td>
                    <td>${escapeHtml(row[2])}</td>
                    <td>${escapeHtml(row[3])}</td>
                    <td style="text-align:right"><b>${fmt(row[4])}</b></td>
                    <td>${escapeHtml(row[5] || '-')}</td>
                    <td style="text-align:center">
                        <button data-row="${row[6]}" class="action-btn delete-btn" title="Hapus"><span class="material-icons-round" style="font-size: 18px;">delete</span></button>
                    </td>
                </tr>
                `;
            }).join('');
            populateCatFilter(res.history);

            const totalTrx = res.history.length;
            const totalNominal = res.history.reduce((sum, row) => sum + (parseFloat(row[4]) || 0), 0);
            const avgTrx = totalTrx > 0 ? totalNominal / totalTrx : 0;
            document.getElementById('stat-total-trx').innerText = totalTrx + ' Transaksi';
            document.getElementById('stat-avg-trx').innerText = fmt(avgTrx);

            if (res.availableYears && res.availableYears.length > 0) {
                const selY = document.getElementById('selYear');
                const currentY = selY.value;
                const availableYears = res.availableYears.map(y => String(y));
                selY.innerHTML = res.availableYears.map(y => `<option value="${y}">${y}</option>`).join('');
                if (availableYears.includes(currentY)) {
                    selY.value = currentY;
                } else {
                    selY.value = availableYears[0];
                }
            }

            updateHeaderPeriod();

            masterData = res;
            drawChart(res.monthlyChart);

            // Pre-render dashboard view data; other views render on demand via switchView
            updatePagination();

            if (isInitialLoad) {
                const loader = document.getElementById('initial-loader');
                if (loader) loader.classList.add('hidden');
                isInitialLoad = false;
            } else {
                const cLoader = document.getElementById('content-loader');
                if (cLoader) cLoader.classList.add('hidden');
            }
        } catch (err) {
            console.error("Error in handleDataSuccess:", err);
            if (isInitialLoad) {
                const loader = document.getElementById('initial-loader');
                if (loader) loader.classList.add('hidden');
                isInitialLoad = false;
            } else {
                const cLoader = document.getElementById('content-loader');
                if (cLoader) cLoader.classList.add('hidden');
            }
        }
    }

    function drawChart(monthlyData) {
        const ctx = document.getElementById('chart').getContext('2d');
        if (myChart) myChart.destroy();

        const labels = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        const colors = window.getThemeColors ? window.getThemeColors() : { text: '#71717A', grid: 'rgba(24, 24, 27, 0.08)', primary: '#10B981', primaryLight: 'rgba(16, 185, 129, 0.1)', danger: '#EF4444', dangerLight: 'rgba(239, 68, 68, 0.1)' };

        myChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [
                    { label: 'Masuk', data: monthlyData.map(d => d.in), borderColor: colors.primary, backgroundColor: colors.primaryLight, fill: true, tension: 0.4 },
                    { label: 'Keluar', data: monthlyData.map(d => d.out), borderColor: colors.danger, backgroundColor: colors.dangerLight, fill: true, tension: 0.4 }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: {
                            color: colors.text,
                            usePointStyle: true,
                            pointStyle: 'rectRounded',
                            padding: 20,
                            font: { family: 'Outfit', weight: '500' }
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: function (context) {
                                let label = context.dataset.label || '';
                                if (label) label += ': ';
                                if (context.parsed.y !== null) {
                                    label += fmt(context.parsed.y);
                                }
                                return label;
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        grid: { color: colors.grid },
                        ticks: {
                            color: colors.text,
                            callback: function (value) {
                                return fmt(value);
                            }
                        }
                    },
                    x: {
                        grid: { display: false },
                        ticks: { color: colors.text }
                    }
                }
            }
        });
    }

    function renderReport(mode, isAnnual) {
        console.log("renderReport called. mode=" + mode + ", isAnnual=" + isAnnual);
        try {
            if (!masterData || !masterData.summary) {
                console.warn("masterData.summary is missing. Skipping renderReport.");
                return;
            }
            const res = masterData;
            const prefix = isAnnual ? 'annual-' : '';

            // ── Source data: YTD for Annual, monthly for Laporan ──
            const inRef = isAnnual ? (Number(res.ytdSummary.in) || 0) : (Number(res.summary.in) || 0);
            const outRef = isAnnual ? (Number(res.ytdSummary.out) || 0) : (Number(res.summary.out) || 0);
            const saldoCurr = inRef - outRef;

            const mIdx = parseInt(document.getElementById('selMonth').value);
            const yIdx = parseInt(document.getElementById('selYear').value);

            // ── Rasio Pengeluaran (budgetPct) ──
            const budgetPct = inRef > 0 ? (outRef / inRef) * 100 : (outRef > 0 ? 100 : 0);
            const budgetPctEl = document.getElementById(prefix + 'budgetPct');
            updateDOM(prefix + 'budgetPct', budgetPct, budgetPct.toFixed(1) + "%");
            if (budgetPctEl) budgetPctEl.style.color = budgetPct > 80 ? "var(--danger)" : "var(--primary)";

            // ── Saving Rate (Annual: YTD analysis; Laporan dihitung dari Total Pemasukan Saving di bawah) ──
            if (isAnnual) {
                const analysisObjForRate = res.ytdAnalysis || {};
                const totalSavingsVal = Number(analysisObjForRate.savings) || 0;
                const savingRate = inRef > 0 ? (totalSavingsVal / inRef) * 100 : 0;
                const savingValEl = document.getElementById(prefix + 'savingVal');
                updateDOM(prefix + 'savingVal', savingRate, savingRate.toFixed(1) + "%");
                if (savingValEl) savingValEl.style.color = savingRate > 20 ? "var(--success)" : "var(--danger)";
            }

            // ── Cash Flow tile ──
            const elType = document.getElementById(prefix + 'saldoType');
            const typeText = isAnnual
                ? (saldoCurr >= 0 ? "SURPLUS YTD" : "DEFISIT YTD")
                : (saldoCurr >= 0 ? "SURPLUS" : "DEFISIT");
            if (elType) {
                elType.innerText = typeText;
                elType.style.color = saldoCurr >= 0 ? "var(--success)" : "var(--danger)";
            }
            const saldoNominalEl = document.getElementById(prefix + 'saldoNominal');
            if (saldoNominalEl) {
                saldoNominalEl.innerText = fmt(saldoCurr);
                saldoNominalEl.style.color = saldoCurr >= 0 ? "var(--success)" : "var(--danger)";
            }

            const saldoBandingEl = document.getElementById(prefix + 'saldoBanding');
            const kasValEl = document.getElementById(prefix + 'kasVal');

            if (!isAnnual) {
                const prevIdx = mIdx === 0 ? 11 : mIdx - 1;
                const saldoPrev = res.monthlyChart[prevIdx].in - res.monthlyChart[prevIdx].out;
                if (Math.abs(saldoPrev) > 0) {
                    const saldoDiff = saldoCurr - saldoPrev;
                    const diffLabel = saldoDiff >= 0 ? 'Naik' : 'Turun';
                    updateDOM(prefix + 'saldoBanding', null, `${diffLabel} ${fmt(Math.abs(saldoDiff))} vs Bln Lalu`);
                    if (saldoBandingEl) saldoBandingEl.style.color = saldoDiff >= 0 ? "var(--success)" : "var(--danger)";
                } else {
                    updateDOM(prefix + 'saldoBanding', null, "N/A");
                    if (saldoBandingEl) saldoBandingEl.style.color = "var(--text-variant)";
                }
            } else {
                const monthNamesFull = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
                updateDOM(prefix + 'saldoBanding', null, "Akumulasi Jan–" + (monthNamesFull[mIdx] || ''));
                if (saldoBandingEl) saldoBandingEl.style.color = "var(--text-variant)";
            }

            const rasio = inRef > 0 ? (outRef / inRef) * 100 : (outRef > 0 ? 100 : 0);
            updateDOM(prefix + 'kasVal', null, rasio < 50 ? "Healthy" : (rasio < 90 ? "Moderate" : "Watch"));
            if (kasValEl) kasValEl.style.color = rasio < 50 ? "var(--success)" : (rasio < 90 ? "var(--warning)" : "var(--danger)");

            // ── Days calculation ──
            const MS_PER_DAY = 1000 * 60 * 60 * 24;
            const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            let daysPassed, totalDays;

            if (isAnnual) {
                // YTD: Jan 1 → today (or end of selected month if past year)
                const jan1 = new Date(yIdx, 0, 1);
                const endOfSelectedMonth = new Date(yIdx, mIdx + 1, 0);
                if (yIdx === now.getFullYear() && mIdx >= now.getMonth()) {
                    daysPassed = Math.floor((startOfToday - jan1) / MS_PER_DAY) + 1;
                } else {
                    daysPassed = Math.floor((endOfSelectedMonth - jan1) / MS_PER_DAY) + 1;
                }
                totalDays = (yIdx % 4 === 0 && (yIdx % 100 !== 0 || yIdx % 400 === 0)) ? 366 : 365;
            } else {
                const isCurrentSelectedMonth = mIdx === now.getMonth() && yIdx === now.getFullYear();
                totalDays = new Date(yIdx, mIdx + 1, 0).getDate();
                daysPassed = isCurrentSelectedMonth ? now.getDate() : totalDays;
            }

            // ── Daily expense indicator ──
            const avgDailyExp = outRef / (daysPassed || 1);
            updateDOM(prefix + 'dailyExpValIndicator', avgDailyExp, fmt(avgDailyExp));

            // ── Laporan: daily expense tile visibility ──
            if (!isAnnual) {
                const hasExpenseData = outRef > 0;
                const dailyExpenseContent = document.getElementById('laporanDailyActualExpenseContent');
                if (dailyExpenseContent) dailyExpenseContent.style.display = hasExpenseData ? 'flex' : 'none';
                setDisplay('laporanDailyActualExpenseEmpty', hasExpenseData ? 'none' : 'block');
                updateDOM('laporanDailyActualExpense', avgDailyExp, fmt(avgDailyExp));
            } else {
                const hasExpenseDataAnnual = outRef > 0;
                const dailyExpenseContentAnnual = document.getElementById('annual-dailyActualExpenseContent');
                if (dailyExpenseContentAnnual) dailyExpenseContentAnnual.style.display = hasExpenseDataAnnual ? 'flex' : 'none';
                setDisplay('annual-dailyActualExpenseEmpty', hasExpenseDataAnnual ? 'none' : 'block');
            }

            // ── Prediction tiles (Annual only has these) ──
            if (document.getElementById(prefix + 'predictVal')) {
                const avgDailyIn = inRef / (daysPassed || 1);
                const predictedTotal = avgDailyExp * totalDays;
                const predictedInTotal = avgDailyIn * totalDays;
                const estBalance = predictedInTotal - predictedTotal;
                updateDOM(prefix + 'predictVal', predictedTotal, fmt(predictedTotal));
                updateDOM(prefix + 'predictInVal', predictedInTotal, fmt(predictedInTotal));
                updateDOM(prefix + 'estimatedBalanceVal', estBalance, fmt(estBalance));
                const estBalStatusEl = document.getElementById(prefix + 'estimatedBalanceStatus');
                if (estBalStatusEl) {
                    estBalStatusEl.innerText = estBalance >= 0 ? "SURPLUS ESTIMASI" : "DEFISIT ESTIMASI";
                    estBalStatusEl.style.color = estBalance >= 0 ? "var(--success)" : "var(--danger)";
                }
                const estBalValEl = document.getElementById(prefix + 'estimatedBalanceVal');
                if (estBalValEl) estBalValEl.style.color = estBalance >= 0 ? "var(--success)" : "var(--danger)";
            }

            // ── Rasio Pribadi vs Rumah ──
            const dpribData = isAnnual ? (res.ytdRatios.pribadi || 0) : (res.ratios ? res.ratios.pribadi : 0);
            const drumahData = isAnnual ? (res.ytdRatios.rumah || 0) : (res.ratios ? res.ratios.rumah : 0);
            const dPribPct = outRef > 0 ? (dpribData / outRef) * 100 : 0;
            const dRumahPct = outRef > 0 ? (drumahData / outRef) * 100 : 0;
            const dOtherPct = Math.max(0, 100 - dPribPct - dRumahPct);

            const dElBarPrib = document.getElementById(prefix + 'bar-pribadi');
            const dElBarRumah = document.getElementById(prefix + 'bar-rumah');
            const dElBarOther = document.getElementById(prefix + 'bar-other');
            if (dElBarPrib && dElBarRumah) {
                dElBarPrib.style.width = dPribPct + "%";
                dElBarRumah.style.width = dRumahPct + "%";
                if (dElBarOther) dElBarOther.style.width = dOtherPct + "%";
                updateDOM(prefix + 'ratio-pribadi-pct', dPribPct, dPribPct.toFixed(1) + "%");
                updateDOM(prefix + 'ratio-rumah-pct', dRumahPct, dRumahPct.toFixed(1) + "%");
                updateDOM(prefix + 'val-pribadi', dpribData, fmt(dpribData));
                updateDOM(prefix + 'val-rumah', drumahData, fmt(drumahData));
            }

            // ── Rasio Pengeluaran vs Pemasukan ──
            let dOutRatio = 0, dInRatio = 100;
            if (inRef > 0) { dOutRatio = (outRef / inRef) * 100; dInRatio = 100 - dOutRatio; }
            else if (outRef > 0) { dOutRatio = 100; dInRatio = 0; }
            const dElBarExp = document.getElementById(prefix + 'bar-exp');
            const dElBarInc = document.getElementById(prefix + 'bar-inc');
            if (dElBarExp && dElBarInc) {
                dElBarExp.style.width = Math.max(0, Math.min(dOutRatio, 100)) + "%";
                dElBarInc.style.width = Math.max(0, Math.min(dInRatio, 100)) + "%";
                updateDOM(prefix + 'ratio-exp-pct', dOutRatio, dOutRatio.toFixed(1) + "%");
                updateDOM(prefix + 'ratio-inc-pct', dInRatio, dInRatio.toFixed(1) + "%");
                updateDOM(prefix + 'val-exp', outRef, fmt(outRef));
                updateDOM(prefix + 'val-inc', inRef, fmt(inRef));
            }

            // ── KPI summary cards (Annual: total & avg) ──
            if (isAnnual) {
                // Divisor = jumlah bulan YTD yang sudah berjalan
                let annualDivisor = mIdx + 1;
                if (yIdx === now.getFullYear() && annualDivisor > (now.getMonth() + 1)) {
                    annualDivisor = now.getMonth() + 1;
                }
                const avgMonthlyIn = inRef / (annualDivisor || 1);
                const avgMonthlyOut = outRef / (annualDivisor || 1);
                const avgMonthlyBal = avgMonthlyIn - avgMonthlyOut;

                const totalAnnualTrx = res.ytdTotalTrxCount !== undefined
                    ? (Number(res.ytdTotalTrxCount) || 0)
                    : res.ytdMonthlyFrequency.reduce((sum, val) => sum + val, 0);

                const totalAnnualNominal = res.ytdTotalNominal !== undefined
                    ? (Number(res.ytdTotalNominal) || 0)
                    : (inRef + outRef + (Number(res.ytdSummary.internalIn) || 0) + (Number(res.ytdSummary.internalOut) || 0));

                const avgNominalPerTrx = totalAnnualTrx > 0 ? (totalAnnualNominal / totalAnnualTrx) : 0;
                const avgAnnualTrxFreq = totalAnnualTrx / (annualDivisor || 1);

                updateDOM('annual-txtAvgInMtd', inRef, fmt(inRef));
                updateDOM('annual-txtAvgOutMtd', outRef, fmt(outRef));
                updateDOM('annual-avgInMtd', avgMonthlyIn, fmt(avgMonthlyIn));
                updateDOM('annual-avgOutMtd', avgMonthlyOut, fmt(avgMonthlyOut));
                updateDOM('annual-avgBalMtd', avgMonthlyBal, fmt(avgMonthlyBal));

                // Rata-rata Transaksi: rata-rata frekuensi transaksi per periode selama tahun berjalan
                updateDOM('annual-avg-trx-val', avgAnnualTrxFreq, Math.round(avgAnnualTrxFreq) + ' Transaksi');
                // Rata-rata Pengeluaran: rata-rata nominal transaksi (Rp) selama tahun berjalan
                updateDOM('annual-avg-out-val', avgNominalPerTrx, fmt(avgNominalPerTrx));

                const btnAnnualAvgTrx = document.getElementById('annual-btn-avg-trx');
                if (btnAnnualAvgTrx) btnAnnualAvgTrx.title = "Rata-rata frekuensi transaksi per bulan tahun berjalan";
                const btnAnnualAvgOut = document.getElementById('annual-btn-avg-out');
                if (btnAnnualAvgOut) btnAnnualAvgOut.title = "Rata-rata nominal per transaksi tahun berjalan (" + totalAnnualTrx + " transaksi)";

                // ── INVESTASI container KPI cards (harus dihitung dulu karena dipakai di Total Aset) ──
                const inv = res.investasiPortofolio || {};
                const invAsset = Number(inv.asset) || 0;
                const invDana = Number(inv.dana) || 0;
                const invModal = Number(inv.modal) || 0;
                const invTrading = Number(inv.trading) || 0;
                const invEmas = Number(inv.emas) || 0;
                const invProfitVal = Number(inv.profitValue) || 0;
                const invProfitRatio = Number(inv.profitRatio) || 0;
                const invTradingRatio = Number(inv.tradingRatio) || 0;
                const invEmasRatio = Number(inv.emasRatio) || 0;

                // Saldo Portofolio = Asset + Dana Investasi (computed)
                const invSaldo = invAsset + invDana;

                // ── Total Aset = Sisa Saldo + Total Nilai Portofolio Investasi ──
                // Sisa Saldo: saldo utama = initialBalance + (pemasukan − pengeluaran bulan ini)
                // (formula identik dengan txtBal di Dashboard)
                const sisaSaldo = (Number(res.initialBalance) || 0) + (Number(res.summary.in) || 0) - (Number(res.summary.out) || 0) - (Number(res.summary.internalIn) || 0) + (Number(res.summary.internalOut) || 0);
                const annualAset = sisaSaldo + invSaldo;
                updateDOM('annual-totalAsetVal', annualAset, fmt(annualAset));

                // ── Annual Income KPI: Gaji, TPP, Bonus (YTD accumulation) ──
                const ytdCategoryTotalsNorm = {};
                Object.entries(res.ytdCategoryTotals || {}).forEach(([cat, total]) => {
                    ytdCategoryTotalsNorm[normalizeCategoryKeyClient(cat)] = Number(total) || 0;
                });
                const annualGaji = ytdCategoryTotalsNorm['gaji'] || 0;
                const annualTpp = ytdCategoryTotalsNorm['tpp'] || 0;
                const annualBonus = ytdCategoryTotalsNorm['bonus'] || 0;
                updateDOM('annual-gajiVal', annualGaji, fmt(annualGaji));
                updateDOM('annual-tppVal', annualTpp, fmt(annualTpp));
                updateDOM('annual-bonusVal', annualBonus, fmt(annualBonus));

                // Profit/Loss = from Budget!O1 and N1
                const invPL = invProfitVal;
                const invPLPct = invProfitRatio;

                // Determine P/L state: profit / loss / impas
                const isPLProfit = invPL > 0;
                const isPLLoss = invPL < 0;
                // Colors via CSS variable tokens (theme-aware)
                const plColor = isPLProfit ? 'var(--success)' : (isPLLoss ? 'var(--danger)' : 'var(--primary)');
                const plBgColor = isPLProfit ? 'var(--primary-light)' : (isPLLoss ? 'var(--danger-light)' : 'var(--primary-light)');
                const plIcon = isPLProfit ? 'trending_up' : (isPLLoss ? 'trending_down' : 'trending_flat');
                const plBadgeTxt = isPLProfit ? 'PROFIT' : (isPLLoss ? 'RUGI' : 'IMPAS');
                const plBadgeBg = isPLProfit ? 'var(--primary-light)' : (isPLLoss ? 'var(--danger-light)' : 'var(--warning-light)');
                const plBadgeClr = isPLProfit ? 'var(--success)' : (isPLLoss ? 'var(--danger)' : 'var(--warning)');

                // Update DOM — simple currency cards
                updateDOM('annual-inv-saldo', invSaldo, fmt(invSaldo));
                updateDOM('annual-inv-asset', invAsset, fmt(invAsset));
                updateDOM('annual-inv-dana', invDana, fmt(invDana));
                updateDOM('annual-inv-trading', invTrading, fmt(invTrading));
                updateDOM('annual-inv-emas', invEmas, fmt(invEmas));

                // Update Trading & Emas Ratios
                const elTradingRatio = document.getElementById('annual-inv-trading-ratio');
                if (elTradingRatio) {
                    elTradingRatio.innerText = invTradingRatio.toFixed(2) + '%';
                    elTradingRatio.style.color = invTradingRatio >= 0 ? 'var(--success)' : 'var(--danger)';
                }
                const elEmasRatio = document.getElementById('annual-inv-emas-ratio');
                if (elEmasRatio) {
                    elEmasRatio.innerText = invEmasRatio.toFixed(2) + '%';
                    elEmasRatio.style.color = invEmasRatio >= 0 ? 'var(--success)' : 'var(--danger)';
                }

                // P/L nominal + percentage
                const elPLNom = document.getElementById('annual-inv-pl-nominal');
                if (elPLNom) { elPLNom.innerText = fmt(invPL); elPLNom.style.color = plColor; }
                const elPLPct = document.getElementById('annual-inv-pl-pct');
                if (elPLPct) {
                    const sign = invPLPct > 0 ? '+' : '';
                    elPLPct.innerText = sign + invPLPct.toFixed(2) + '%';
                    elPLPct.style.color = plColor;
                }

                // P/L badge
                const elBadge = document.getElementById('annual-inv-pl-badge');
                if (elBadge) {
                    elBadge.innerText = plBadgeTxt;
                    elBadge.style.background = plBadgeBg;
                    elBadge.style.color = plBadgeClr;
                }

                // P/L icon & icon-wrap background
                const elIcon = document.getElementById('annual-inv-pl-icon');
                if (elIcon) { elIcon.innerText = plIcon; elIcon.style.color = plColor; }
                const elWrap = document.getElementById('annual-inv-pl-icon-wrap');
                if (elWrap) { elWrap.style.background = plBgColor; }
            }

            // ── Budget Pribadi & Rumah cards ──
            if (!isAnnual) {
                renderBudgetCategoryCards(res.monthlyBudgetPribadi, 'budgetPribadiList', 'budgetPribadiEmpty');
                renderBudgetCategoryCards(res.monthlyBudgetRumah, 'budgetRumahList', 'budgetRumahEmpty');
            } else {
                renderBudgetCategoryCards(res.ytdBudgetPribadi, 'annual-budgetPribadiList', 'annual-budgetPribadiEmpty');
                renderBudgetCategoryCards(res.ytdBudgetRumah, 'annual-budgetRumahList', 'annual-budgetRumahEmpty');
            }

            // ── Laporan-specific: income source cards + top categories ──
            if (!isAnnual) {
                const monthlyCategoryTotals = {};
                Object.entries(res.monthlyCategoryTotals || {}).forEach(([category, total]) => {
                    monthlyCategoryTotals[normalizeCategoryKeyClient(category)] = Number(total) || 0;
                });
                const gajiTotal = monthlyCategoryTotals['gaji'] || 0;
                const tppTotal = monthlyCategoryTotals['tpp'] || 0;
                const bonusTotal = monthlyCategoryTotals['bonus'] || 0;
                const sourceMatchedCount = [gajiTotal, tppTotal, bonusTotal].filter(t => t > 0).length;
                const selectedMonthLabel = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'][mIdx] || '';

                updateDOM('laporanGajiVal', gajiTotal, fmt(gajiTotal));
                updateDOM('laporanTppVal', tppTotal, fmt(tppTotal));
                updateDOM('laporanBonusVal', bonusTotal, fmt(bonusTotal));

                updateDOM('laporanSourceVal', null, 'Sheet Input Data');
                const sourceMetaEl = document.getElementById('laporanSourceMeta');
                if (sourceMetaEl) sourceMetaEl.innerText = `${selectedMonthLabel} ${yIdx} | ${sourceMatchedCount}/3 kategori terisi`;

                // Top expense categories (Laporan)
                const topExpenseContainer = document.getElementById('laporanTopExpenseCategories');
                const monthlyCategories = Object.entries(res.monthlyCategoryRealization || {})
                    .filter(([, total]) => (parseFloat(total) || 0) > 0)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 5);
                if (topExpenseContainer) {
                    topExpenseContainer.innerHTML = monthlyCategories.map(([category, total], index) => {
                        const share = outRef > 0 ? (total / outRef) * 100 : 0;
                        return `
                            <div class="top-category-item">
                                <div style="display: flex; align-items: center; gap: 12px; min-width: 0;">
                                    <div class="top-category-rank">${index + 1}</div>
                                    <div style="min-width: 0;">
                                        <div class="top-category-name">${escapeHtml(category).toUpperCase()}</div>
                                        <div class="top-category-share">${share.toFixed(1)}% dari total pengeluaran</div>
                                    </div>
                                </div>
                                <div class="top-category-value">${fmt(total)}</div>
                            </div>
                        `;
                    }).join('');
                }
                setDisplay('laporanTopExpenseCategories', monthlyCategories.length > 0 ? 'flex' : 'none');
                setDisplay('laporanTopExpenseCategoriesEmpty', monthlyCategories.length > 0 ? 'none' : 'block');

                // ── Saving Container (Laporan): Pemasukan, Penarikan, Saldo ──
                const savingInList = document.getElementById('laporanSavingInList');
                const savingOutList = document.getElementById('laporanSavingOutList');

                const historyRows = Array.isArray(res.history) ? res.history : [];
                const savingInMap = {};
                const savingOutMap = {};
                let totalSavingIn = 0;
                let totalSavingOut = 0;

                const KW_SAVINGS = ['investasi', 'saham', 'reksadana', 'crypto', 'obligasi', 'emas', 'invest', 'saving', 'tabungan', 'deposito', 'dana darurat', 'simpanan'];

                historyRows.forEach(row => {
                    const desc = String(row[2] || '').trim();
                    const cat = String(row[3] || '').trim().toLowerCase();
                    const nominal = parseFloat(row[4]) || 0;
                    const tag = String(row[5] || '').trim().toLowerCase();
                    const descLower = desc.toLowerCase();
                    const isTarikSaving = (descLower === 'tarik' || descLower.startsWith('tarik') || descLower.startsWith('penarikan')) && (cat === 'saving' || cat.startsWith('saving'));
                    const typeCode = isTarikSaving ? 'internal-out' : normalizeTransactionTypeCode(row[1]);

                    const isSavingTag = tag.includes('saving') || tag.includes('tabungan');
                    const isSavingCatOrDesc = KW_SAVINGS.some(kw => cat.includes(kw) || descLower.includes(kw));
                    const isSavingTrx = isSavingTag || isSavingCatOrDesc || isTarikSaving;

                    if (!isSavingTrx || nominal <= 0) return;

                    const descLabel = desc || (row[3] ? String(row[3]).trim() : 'Tabungan');

                    if (typeCode === 'internal-out' || String(row[1] || '').toUpperCase() === 'OUT' || isTarikSaving) {
                        savingOutMap[descLabel] = (savingOutMap[descLabel] || 0) + nominal;
                        totalSavingOut += nominal;
                    } else if (typeCode === 'internal-in' || String(row[1] || '').toUpperCase() === 'IN') {
                        savingInMap[descLabel] = (savingInMap[descLabel] || 0) + nominal;
                        totalSavingIn += nominal;
                    }
                });

                const savingInEntries = Object.entries(savingInMap).sort((a, b) => b[1] - a[1]);
                const savingOutEntries = Object.entries(savingOutMap).sort((a, b) => b[1] - a[1]);

                // Render Card 1: Pemasukan Saving (Reusing Pengeluaran Tertinggi UI/style)
                if (savingInList) {
                    savingInList.innerHTML = savingInEntries.map(([desc, total], index) => {
                        const share = totalSavingIn > 0 ? (total / totalSavingIn) * 100 : 0;
                        return `
                            <div class="top-category-item">
                                <div style="display: flex; align-items: center; gap: 12px; min-width: 0;">
                                    <div class="top-category-rank top-category-rank-success">${index + 1}</div>
                                    <div style="min-width: 0;">
                                        <div class="top-category-name" title="${escapeHtml(desc)}">${escapeHtml(desc).toUpperCase()}</div>
                                        <div class="top-category-share">${share.toFixed(1)}% dari total pemasukan</div>
                                    </div>
                                </div>
                                <div class="top-category-value top-category-value-success">${fmt(total)}</div>
                            </div>
                        `;
                    }).join('');
                }
                setDisplay('laporanSavingInList', savingInEntries.length > 0 ? 'flex' : 'none');
                setDisplay('laporanSavingInEmpty', savingInEntries.length > 0 ? 'none' : 'block');

                // Render Card 2: Penarikan Saving (Reusing Pengeluaran Tertinggi UI/style)
                if (savingOutList) {
                    savingOutList.innerHTML = savingOutEntries.map(([desc, total], index) => {
                        const share = totalSavingOut > 0 ? (total / totalSavingOut) * 100 : 0;
                        return `
                            <div class="top-category-item">
                                <div style="display: flex; align-items: center; gap: 12px; min-width: 0;">
                                    <div class="top-category-rank top-category-rank-danger">${index + 1}</div>
                                    <div style="min-width: 0;">
                                        <div class="top-category-name" title="${escapeHtml(desc)}">${escapeHtml(desc).toUpperCase()}</div>
                                        <div class="top-category-share">${share.toFixed(1)}% dari total penarikan</div>
                                    </div>
                                </div>
                                <div class="top-category-value">${fmt(total)}</div>
                            </div>
                        `;
                    }).join('');
                }
                setDisplay('laporanSavingOutList', savingOutEntries.length > 0 ? 'flex' : 'none');
                setDisplay('laporanSavingOutEmpty', savingOutEntries.length > 0 ? 'none' : 'block');

                // Render Card 3: Saldo Saving (Referencing Card Gaji UI/style)
                const netSavingVal = (savingInEntries.length > 0 || savingOutEntries.length > 0)
                    ? (totalSavingIn - totalSavingOut)
                    : (Number(res.monthlyAnalysis && res.monthlyAnalysis.savings !== undefined ? res.monthlyAnalysis.savings : 0));

                updateDOM('laporanSavingSaldoVal', netSavingVal, fmt(netSavingVal));
                const savingSaldoValEl = document.getElementById('laporanSavingSaldoVal');
                if (savingSaldoValEl) {
                    savingSaldoValEl.style.color = netSavingVal >= 0 ? 'var(--primary)' : 'var(--danger)';
                }
                const totalInEl = document.getElementById('laporanSavingTotalIn');
                if (totalInEl) totalInEl.innerText = fmt(totalSavingIn);
                const totalOutEl = document.getElementById('laporanSavingTotalOut');
                if (totalOutEl) totalOutEl.innerText = fmt(totalSavingOut);

                // ── Saving Rate (Page Laporan): Total Pemasukan Saving ÷ Total Pemasukan Dashboard × 100% ──
                const totalIncomeDashboard = Number(res.summary && res.summary.in) || 0;
                const laporanSavingRate = totalIncomeDashboard > 0 ? (totalSavingIn / totalIncomeDashboard) * 100 : 0;
                const savingValEl = document.getElementById('savingVal');
                updateDOM('savingVal', laporanSavingRate, laporanSavingRate.toFixed(1) + "%");
                if (savingValEl) savingValEl.style.color = laporanSavingRate > 20 ? "var(--success)" : "var(--danger)";

                // Budget realization table (Laporan)
                const budgetRealizationData = res.monthlyBudgetRealization;
                renderBudgetRealization(budgetRealizationData, 'reportBudgetRealizationBody', 'reportBudgetRealizationEmpty');

                const validItems = Array.isArray(budgetRealizationData) ? budgetRealizationData.filter(i => (Number(i.budget) || 0) > 0) : [];
                let totalUsage = 0;
                validItems.forEach(item => {
                    const b = Number(item.budget) || 0;
                    const a = Number(item.actual) || 0;
                    totalUsage += (a / b) * 100;
                });
                const avgUsage = validItems.length > 0 ? totalUsage / validItems.length : 0;
                const badgeEl = document.getElementById('avgUsageBadge');
                if (badgeEl) {
                    badgeEl.style.display = validItems.length > 0 ? 'inline-block' : 'none';
                    badgeEl.innerText = `USAGE: ${avgUsage.toFixed(1)}%`;
                }
            }

            // ── Annual-specific: top categories (YTD) + frequency chart + budget realization ──
            if (isAnnual) {
                // Top YTD expense categories — same layout as Laporan
                const ytdCategories = Object.entries(res.ytdCategoryRealization || {})
                    .filter(([, total]) => (parseFloat(total) || 0) > 0)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 5);

                const annualTopExpContainer = document.getElementById('annual-topExpenseCategories');
                if (annualTopExpContainer) {
                    annualTopExpContainer.innerHTML = ytdCategories.map(([cat, total], i) => {
                        const share = outRef > 0 ? (total / outRef) * 100 : 0;
                        return `
                            <div class="top-category-item">
                                <div style="display: flex; align-items: center; gap: 12px; min-width: 0;">
                                    <div class="top-category-rank">${i + 1}</div>
                                    <div style="min-width: 0;">
                                        <div class="top-category-name">${escapeHtml(cat).toUpperCase()}</div>
                                        <div class="top-category-share">${share.toFixed(1)}% dari total pengeluaran</div>
                                    </div>
                                </div>
                                <div class="top-category-value">${fmt(total)}</div>
                            </div>
                        `;
                    }).join('');
                }
                setDisplay('annual-topExpenseCategories', ytdCategories.length > 0 ? 'flex' : 'none');
                setDisplay('annualTopExpenseCategoriesEmpty', ytdCategories.length > 0 ? 'none' : 'block');

                // YTD Budget realization table (same renderBudgetRealization function as Laporan)
                renderBudgetRealization(res.ytdBudgetRealization, 'annualBudgetRealizationBody', 'annualBudgetRealizationEmpty');

                // Annual avgUsageBadge
                const annualValidItems = Array.isArray(res.ytdBudgetRealization) ? res.ytdBudgetRealization.filter(i => (Number(i.budget) || 0) > 0) : [];
                let annualTotalUsage = 0;
                annualValidItems.forEach(item => {
                    const b = Number(item.budget) || 0;
                    const a = Number(item.actual) || 0;
                    annualTotalUsage += (a / b) * 100;
                });
                const annualAvgUsage = annualValidItems.length > 0 ? annualTotalUsage / annualValidItems.length : 0;
                const annualBadgeEl = document.getElementById('annual-avgUsageBadge');
                if (annualBadgeEl) {
                    annualBadgeEl.style.display = annualValidItems.length > 0 ? 'inline-block' : 'none';
                    annualBadgeEl.innerText = `USAGE: ${annualAvgUsage.toFixed(1)}%`;
                }
                renderBudgetCategoryCards(res.ytdBudgetPribadi, 'annual-budgetPribadiList', 'annual-budgetPribadiEmpty');
                renderBudgetCategoryCards(res.ytdBudgetRumah, 'annual-budgetRumahList', 'annual-budgetRumahEmpty');

                // Rasio Budget vs Aktual tile
                if (document.getElementById('annual-vs-real-pct')) {
                    const budgetLimits = isAnnual ? (res.ytdBudgetLimits || {}) : (res.budgetLimits || {});
                    let totalBudgetTarget = 0, totalRealization = 0;
                    const ytdRealizationByKey = {};
                    Object.entries(res.ytdCategoryRealization || {}).forEach(([cat, val]) => {
                        ytdRealizationByKey[normalizeCategoryKeyClient(cat)] = Number(val) || 0;
                    });
                    Object.entries(budgetLimits).forEach(([cat, bVal]) => {
                        totalBudgetTarget += Number(bVal) || 0;
                        totalRealization += ytdRealizationByKey[normalizeCategoryKeyClient(cat)] || 0;
                    });
                    const totalPct = totalBudgetTarget > 0 ? (totalRealization / totalBudgetTarget) * 100 : 0;
                    const sisaPct = Math.max(0, 100 - totalPct);
                    updateDOM('annual-vs-real-pct', totalPct, totalPct.toFixed(1) + "%");
                    updateDOM('annual-vs-budget-pct', sisaPct, sisaPct.toFixed(1) + "%");
                    updateDOM('annual-val-vs-real', totalRealization, fmt(totalRealization));
                    updateDOM('annual-val-vs-budget', totalBudgetTarget, fmt(totalBudgetTarget));
                    const barVsReal = document.getElementById('annual-bar-vs-real');
                    const barVsSisa = document.getElementById('annual-bar-vs-sisa');
                    if (barVsReal && barVsSisa) {
                        barVsReal.style.width = Math.min(totalPct, 100) + "%";
                        barVsSisa.style.width = sisaPct + "%";
                        if (totalPct > 100) {
                            barVsReal.style.background = "linear-gradient(90deg, var(--danger), #f87171)";
                            barVsReal.style.borderRadius = "6px";
                            barVsSisa.style.display = "none";
                        } else {
                            barVsReal.style.background = "linear-gradient(90deg, var(--primary), var(--secondary))";
                            barVsReal.style.borderRadius = totalPct >= 100 ? "6px" : "6px 0 0 6px";
                            barVsSisa.style.display = "block";
                        }
                    }
                }
            }

            // ── Daily chart (monthly per-day allowance vs expense) — both modes ──
            const chartId = prefix + 'laporanChart';
            const chartEl = document.getElementById(chartId);
            if (chartEl) {
                const ctxL = chartEl.getContext('2d');
                const colors = window.getThemeColors ? window.getThemeColors() : { text: '#71717A', grid: 'rgba(24, 24, 27, 0.08)', primary: '#10B981', primaryLight: 'rgba(16, 185, 129, 0.1)', danger: '#EF4444', dangerLight: 'rgba(239, 68, 68, 0.1)' };

                const gExp = ctxL.createLinearGradient(0, 0, 0, 250);
                gExp.addColorStop(0, colors.dangerLight); gExp.addColorStop(1, 'rgba(239, 35, 60, 0)');
                const gSak = ctxL.createLinearGradient(0, 0, 0, 250);
                gSak.addColorStop(0, colors.primaryLight); gSak.addColorStop(1, 'rgba(67, 97, 238, 0)');

                if (isAnnual) { if (window.annualChartObj) window.annualChartObj.destroy(); }
                else { if (window.laporanChartObj) window.laporanChartObj.destroy(); }

                const dailyExpsPerMonth = [];
                const dailyAllowancePerMonth = [];
                res.monthlyChart.forEach((d, i) => {
                    const dInM = new Date(yIdx, i + 1, 0).getDate();
                    let daysToDivide = dInM;
                    if (yIdx === now.getFullYear() && i === now.getMonth()) daysToDivide = now.getDate();
                    else if (yIdx === now.getFullYear() && i > now.getMonth()) daysToDivide = 1;
                    dailyExpsPerMonth.push(d.out / (daysToDivide || 1));
                    dailyAllowancePerMonth.push(d.in / (dInM || 1));
                });

                const chartObj = new Chart(ctxL, {
                    type: 'line',
                    data: {
                        labels: ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'],
                        datasets: [
                            { label: 'Saku Harian', data: dailyAllowancePerMonth, borderColor: colors.primary, backgroundColor: gSak, fill: true, tension: 0.4, pointRadius: 2 },
                            { label: 'Pengeluaran Harian', data: dailyExpsPerMonth, borderColor: colors.danger, backgroundColor: gExp, fill: true, tension: 0.4, pointRadius: 2 }
                        ]
                    },
                    options: {
                        responsive: true, maintainAspectRatio: false,
                        plugins: {
                            legend: {
                                display: true,
                                position: 'top',
                                align: 'end',
                                labels: {
                                    color: colors.text,
                                    font: { family: 'Outfit', weight: '500' }
                                }
                            },
                            tooltip: { callbacks: { label: function (ctx) { let l = ctx.dataset.label || ''; if (l) l += ': '; if (ctx.parsed.y !== null) l += fmt(ctx.parsed.y); return l; } } }
                        },
                        scales: {
                            y: {
                                beginAtZero: true,
                                grid: { color: colors.grid },
                                ticks: {
                                    color: colors.text,
                                    callback: v => fmt(v)
                                }
                            },
                            x: {
                                grid: { display: false },
                                ticks: {
                                    color: colors.text
                                }
                            }
                        }
                    }
                });
                if (isAnnual) window.annualChartObj = chartObj; else window.laporanChartObj = chartObj;
            }



            // ── SKOR ANALISIS KEUANGAN 50/30/20 ──
            // Source: monthlyAnalysis for Laporan, ytdAnalysis for Annual (identical formula)
            const analysis = isAnnual ? (res.ytdAnalysis || {}) : (res.monthlyAnalysis || {});
            const totalSavings = Number(analysis.savings) || 0;
            const totalNeeds = Number(analysis.needs) || 0;
            const totalWants = Number(analysis.wants) || 0;
            const hasInvestment = !!analysis.hasInvestment;

            const elInsufficient = document.getElementById(prefix + 'analisis-insufficient');
            const elContainer = document.getElementById(prefix + 'analisis-container');

            if (inRef === 0 || (totalSavings + totalNeeds + totalWants) === 0) {
                if (elInsufficient) elInsufficient.style.display = 'block';
                if (elContainer) elContainer.style.display = 'none';
            } else {
                if (elInsufficient) elInsufficient.style.display = 'none';
                if (elContainer) elContainer.style.display = 'block';

                // Identical formula for both modes
                const sRate = inRef > 0 ? (totalSavings / inRef) * 100 : 0;
                const nRatio = inRef > 0 ? (totalNeeds / inRef) * 100 : 0;
                const wRatio = inRef > 0 ? (totalWants / inRef) * 100 : 0;

                // Badge helper
                const sBadge = sRate >= 20 ? ['Sangat Sehat', 'analysis-badge badge-green'] : (sRate >= 10 ? ['Perlu Perhatian', 'analysis-badge badge-yellow'] : ['Kritis', 'analysis-badge badge-red']);
                const nBadge = nRatio <= 50 ? ['Sangat Sehat', 'analysis-badge badge-green'] : (nRatio <= 60 ? ['Perlu Perhatian', 'analysis-badge badge-yellow'] : ['Kritis', 'analysis-badge badge-red']);
                const wBadge = wRatio <= 30 ? ['Sangat Sehat', 'analysis-badge badge-green'] : (wRatio <= 40 ? ['Perlu Perhatian', 'analysis-badge badge-yellow'] : ['Kritis', 'analysis-badge badge-red']);

                // Update KPI cards
                updateDOM(prefix + 'txtScoreSavingsRate', sRate, sRate.toFixed(1) + "%");
                updateDOM(prefix + 'txtScoreNeedsRatio', nRatio, nRatio.toFixed(1) + "%");
                updateDOM(prefix + 'txtScoreWantsRatio', wRatio, wRatio.toFixed(1) + "%");

                // Badges (only exists in Laporan view)
                const elBadgeSavings = document.getElementById(prefix + 'badgeScoreSavings');
                if (elBadgeSavings) { elBadgeSavings.className = sBadge[1]; elBadgeSavings.innerText = sBadge[0]; }
                const elBadgeNeeds = document.getElementById(prefix + 'badgeScoreNeeds');
                if (elBadgeNeeds) { elBadgeNeeds.className = nBadge[1]; elBadgeNeeds.innerText = nBadge[0]; }
                const elBadgeWants = document.getElementById(prefix + 'badgeScoreWants');
                if (elBadgeWants) { elBadgeWants.className = wBadge[1]; elBadgeWants.innerText = wBadge[0]; }

                // Progress bars
                const barS = document.getElementById(prefix + 'barScoreSavings');
                if (barS) { barS.style.width = Math.min(sRate, 100) + "%"; barS.style.background = sRate >= 20 ? 'var(--success)' : (sRate >= 10 ? 'var(--warning)' : 'var(--danger)'); }
                const barN = document.getElementById(prefix + 'barScoreNeeds');
                if (barN) { barN.style.width = Math.min(nRatio, 100) + "%"; barN.style.background = nRatio <= 50 ? 'var(--primary)' : (nRatio <= 60 ? 'var(--warning)' : 'var(--danger)'); }
                const barW = document.getElementById(prefix + 'barScoreWants');
                if (barW) { barW.style.width = Math.min(wRatio, 100) + "%"; barW.style.background = wRatio <= 30 ? 'var(--warning)' : (wRatio <= 40 ? 'orange' : 'var(--danger)'); }

                // Matrix table
                const diffN = nRatio - 50, diffW = wRatio - 30, diffS = sRate - 20;
                const fmtDiff = diff => (diff >= 0 ? "+" : "") + diff.toFixed(1) + "%";
                const getDiffStyle = (diff, isUpperLimit) => {
                    if (Math.abs(diff) < 0.1) return 'color: var(--text-variant);';
                    if (isUpperLimit) return diff < 0 ? 'color: var(--success);' : 'color: var(--danger);';
                    return diff >= 0 ? 'color: var(--success);' : 'color: var(--danger);';
                };

                updateDOM(prefix + 'matrixNeedsActual', nRatio, nRatio.toFixed(1) + "%");
                updateDOM(prefix + 'matrixWantsActual', wRatio, wRatio.toFixed(1) + "%");
                updateDOM(prefix + 'matrixSavingsActual', sRate, sRate.toFixed(1) + "%");

                const elND = document.getElementById(prefix + 'matrixNeedsDiff');
                if (elND) { elND.innerText = fmtDiff(diffN); elND.style = getDiffStyle(diffN, true); }
                const elWD = document.getElementById(prefix + 'matrixWantsDiff');
                if (elWD) { elWD.innerText = fmtDiff(diffW); elWD.style = getDiffStyle(diffW, true); }
                const elSD = document.getElementById(prefix + 'matrixSavingsDiff');
                if (elSD) { elSD.innerText = fmtDiff(diffS); elSD.style = getDiffStyle(diffS, false); }

                // ── Visual Alokasi Anggaran (dinamis, diurutkan terbesar ke terkecil) ──
                const totalRatios = nRatio + wRatio + sRate;
                const visualContainer = document.getElementById(prefix + 'visualAlokasiContainer');
                if (visualContainer && totalRatios > 0) {
                    // Warna per-kategori: pakai CSS class agar theme-aware (dark/light)
                    // Kebutuhan → Biru (--bar-needs), Tabungan → Hijau (--bar-savings), Wants → Amber (--warning)
                    const ALOKASI_CONFIG = [
                        { key: 'needs', label: 'Kebutuhan (Needs)', value: nRatio, barClass: 'bar-needs', dotClass: 'legend-dot-needs', pctClass: 'legend-pct-needs' },
                        { key: 'wants', label: 'Gaya Hidup (Wants)', value: wRatio, barClass: 'bar-wants', dotClass: 'legend-dot-wants', pctClass: 'legend-pct-wants' },
                        { key: 'savings', label: 'Tabungan (Savings)', value: sRate, barClass: 'bar-savings', dotClass: 'legend-dot-savings', pctClass: 'legend-pct-savings' },
                    ].sort((a, b) => b.value - a.value);  // Urutkan terbesar ke terkecil

                    // Normalisasi agar bar selalu 100% total
                    const sumVals = ALOKASI_CONFIG.reduce((s, item) => s + item.value, 0);

                    const segmentsHtml = ALOKASI_CONFIG.map((item, i) => {
                        const pct = sumVals > 0 ? (item.value / sumVals) * 100 : 0;
                        const isFirst = i === 0, isLast = i === ALOKASI_CONFIG.length - 1;
                        const radius = isFirst && isLast ? '100px'
                            : isFirst ? '100px 0 0 100px'
                                : isLast ? '0 100px 100px 0'
                                    : '0';
                        return `<div class="stacked-segment ${item.barClass}" style="width:${pct.toFixed(2)}%;border-radius:${radius};min-width:${pct > 0 ? '3px' : '0'};" title="${item.label}: ${item.value.toFixed(1)}%"></div>`;
                    }).join('');

                    // Legend konsisten dengan Card Budget Rumah:
                    // tiap item vertikal (nama atas, persen bawah), disusun horizontal wrap terpusat
                    const legendHtml = ALOKASI_CONFIG.map(item => {
                        return `
                            <div style="display:flex; flex-direction:column; align-items:center; gap:3px; padding:6px 10px;">
                                <div style="display:flex; align-items:center; gap:5px;">
                                    <span class="${item.dotClass}" style="display:inline-block; width:8px; height:8px; border-radius:50%; flex-shrink:0;"></span>
                                    <span style="font-size:11px; font-weight:700; color:var(--text);">${item.label}</span>
                                </div>
                                <span class="${item.pctClass}" style="font-size:12px; font-weight:800;">${item.value.toFixed(1)}%</span>
                            </div>`;
                    }).join('');

                    visualContainer.innerHTML = `
                        <div style="height:12px; display:flex; width:100%; background:var(--border); border-radius:100px; overflow:hidden; margin-bottom:16px; box-shadow:inset 0 1px 3px rgba(0,0,0,0.1);">
                            ${segmentsHtml}
                        </div>
                        <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:0; margin-top:4px;">
                            ${legendHtml}
                        </div>
                    `;
                } else if (visualContainer) {
                    visualContainer.innerHTML = `<div style="text-align:center;color:var(--text-variant);font-size:12px;padding:12px 0;">Belum ada data untuk periode ini.</div>`;
                }

                // ── Rasio Anggaran ──
                const monthlyOut = Number(res.summary.out) || 0;
                const ytdOut = Number(res.ytdSummary.out) || 0;

                let ytdMonthCount = mIdx + 1;
                if (yIdx === now.getFullYear() && ytdMonthCount > (now.getMonth() + 1)) {
                    ytdMonthCount = now.getMonth() + 1;
                }
                const avgMonthlyOut = ytdOut / (ytdMonthCount || 1);

                let rasioAnggaran, rasioActualVal, rasioBudgetVal;
                if (isAnnual) {
                    // Annual: read directly from Budget sheet H1 (Actual) & L1 (Budget)
                    const abs = res.annualBudgetSummary || {};
                    rasioActualVal = Number(abs.rasioActual) || 0;
                    rasioBudgetVal = Number(abs.rasioBudget) || 0;
                    rasioAnggaran = rasioBudgetVal > 0 ? (rasioActualVal / rasioBudgetVal) * 100 : 0;
                } else {
                    // Laporan: Pengeluaran bulan terpilih / rata-rata YTD × 100
                    rasioActualVal = monthlyOut;
                    rasioBudgetVal = avgMonthlyOut;
                    rasioAnggaran = avgMonthlyOut > 0 ? (monthlyOut / avgMonthlyOut) * 100 : 0;
                }
                let rasioAnggaranSisa = Math.max(0, 100 - rasioAnggaran);

                const rasioColor = rasioAnggaran > 110 ? 'var(--danger)'
                    : rasioAnggaran > 100 ? 'var(--warning)'
                        : 'var(--success)';
                const barColorLeft = rasioAnggaran > 110
                    ? 'var(--danger)'
                    : rasioAnggaran > 100
                        ? 'var(--warning)'
                        : 'var(--warning)';

                updateDOM(prefix + 'rasioAnggaranVal', rasioAnggaran, rasioAnggaran.toFixed(1) + '%');
                updateDOM(prefix + 'rasioAnggaranSisaPct', rasioAnggaranSisa, rasioAnggaranSisa.toFixed(1) + '%');
                updateDOM(prefix + 'rasioAnggaranExpVal', rasioActualVal, fmt(rasioActualVal));
                updateDOM(prefix + 'rasioAnggaranBudgetVal', rasioBudgetVal, fmt(rasioBudgetVal));

                const barRA = document.getElementById(prefix + 'barRasioAnggaran');
                const barRASisa = document.getElementById(prefix + 'barRasioAnggaranSisa');
                if (barRA) {
                    const usedWidth = Math.min(rasioAnggaran, 100);
                    barRA.style.width = usedWidth + '%';
                    barRA.style.background = barColorLeft;
                    barRA.style.borderRadius = usedWidth >= 100 ? '6px' : '6px 0 0 6px';
                }
                if (barRASisa) {
                    barRASisa.style.display = rasioAnggaran >= 100 ? 'none' : 'block';
                    barRASisa.style.width = rasioAnggaranSisa + '%';
                }
                const textRA = document.getElementById(prefix + 'rasioAnggaranVal');
                if (textRA) textRA.style.color = rasioColor;

                // ── Sisa Budget Rumah ──
                let sisaRumah;
                if (isAnnual) {
                    // Annual: Budget!L3 - H3
                    const abs = res.annualBudgetSummary || {};
                    sisaRumah = (Number(abs.rumahBudget) || 0) - (Number(abs.rumahActual) || 0);
                } else {
                    const targetRumah = avgMonthlyOut * (dRumahPct / 100);
                    const outRumah = res.ratios ? res.ratios.rumah : 0;
                    sisaRumah = targetRumah - outRumah;
                }
                const sisaRumahColor = sisaRumah >= 0 ? 'var(--success)' : 'var(--danger)';
                const formattedSisaRumah = sisaRumah >= 0 ? fmt(sisaRumah) : "-" + fmt(Math.abs(sisaRumah));

                updateDOM(prefix + 'sisaBudgetRumahVal', sisaRumah, formattedSisaRumah);
                const sisaRumahEl = document.getElementById(prefix + 'sisaBudgetRumahVal');
                if (sisaRumahEl) sisaRumahEl.style.color = sisaRumahColor;

                // ── Sisa Budget Pribadi ──
                let sisaPribadi;
                if (isAnnual) {
                    // Annual: Budget!L2 - H2
                    const abs = res.annualBudgetSummary || {};
                    sisaPribadi = (Number(abs.pribadiBudget) || 0) - (Number(abs.pribadiActual) || 0);
                } else {
                    const targetPribadi = avgMonthlyOut * (dPribPct / 100);
                    const outPribadi = res.ratios ? res.ratios.pribadi : 0;
                    sisaPribadi = targetPribadi - outPribadi;
                }
                const sisaPribadiColor = sisaPribadi >= 0 ? 'var(--success)' : 'var(--danger)';
                const formattedSisaPribadi = sisaPribadi >= 0 ? fmt(sisaPribadi) : "-" + fmt(Math.abs(sisaPribadi));

                updateDOM(prefix + 'sisaBudgetPribadiVal', sisaPribadi, formattedSisaPribadi);
                const sisaPribadiEl = document.getElementById(prefix + 'sisaBudgetPribadiVal');
                if (sisaPribadiEl) sisaPribadiEl.style.color = sisaPribadiColor;



                // Update Skor Kesehatan Keuangan
                let score = 100;
                if (nRatio > 50) score -= (nRatio - 50);
                if (wRatio > 30) score -= (wRatio - 30);
                if (sRate < 20) score -= (20 - sRate) * 1.5;
                if (outRef > inRef) score -= 20;
                score = Math.max(1, Math.min(100, Math.round(score)));

                const skorKesehatanContainer = document.getElementById(prefix + 'skorKesehatanContainer');
                const skorKesehatanLabel = document.getElementById(prefix + 'skorKesehatanLabel');
                const barScoreKesehatan = document.getElementById(prefix + 'barScoreKesehatan');

                if (skorKesehatanContainer) {
                    // Always flex if it's rendered, handled by its parent 'analisis-container'
                    updateDOM(prefix + 'skorKesehatanValue', score, score);
                    let predikat = "";
                    let badgeBg = "";
                    let badgeText = "#FFFFFF";
                    let scoreColor = "var(--text)";
                    if (score >= 85) { predikat = "Sangat Baik"; badgeBg = "var(--success)"; scoreColor = "var(--success)"; }
                    else if (score >= 70) { predikat = "Baik"; badgeBg = "var(--primary)"; scoreColor = "var(--primary)"; }
                    else if (score >= 50) { predikat = "Cukup"; badgeBg = "var(--warning)"; scoreColor = "var(--warning)"; }
                    else { predikat = "Perlu Perbaikan"; badgeBg = "var(--danger)"; scoreColor = "var(--danger)"; }

                    if (skorKesehatanLabel) {
                        skorKesehatanLabel.innerText = predikat;
                        skorKesehatanLabel.style.background = badgeBg;
                        skorKesehatanLabel.style.color = badgeText;
                    }
                    if (barScoreKesehatan) {
                        barScoreKesehatan.style.width = score + "%";
                        barScoreKesehatan.style.background = scoreColor;
                    }

                    const elSkorVal = document.getElementById(prefix + 'skorKesehatanValue');
                    if (elSkorVal) elSkorVal.style.color = scoreColor;

                    const elIconBgSkor = document.getElementById('iconBgSkorKesehatan');
                    const elIconSkor = document.getElementById('iconSkorKesehatan');
                    if (elIconBgSkor) elIconBgSkor.style.background = badgeBg;
                    if (elIconSkor) elIconSkor.style.color = badgeText;
                }

                // Awards & Warnings panel
                const awardsId = isAnnual ? 'annual-panelAwards' : 'panelAwards';
                const elAwards = document.getElementById(awardsId);
                if (elAwards) {
                    let panelItems = [];
                    if (nRatio <= 50 && wRatio <= 30 && sRate >= 20) panelItems.push(`<div class="award-card"><span class="material-icons-round" style="color:var(--success);font-size:28px;">emoji_events</span><div><div style="font-weight:700;font-size:14px;">Anggaran Seimbang</div><div style="font-size:11px;color:var(--text-variant);margin-top:4px;">Luar biasa! Alokasi mengikuti aturan 50/30/20 dengan sempurna.</div></div></div>`);
                    if (sRate >= 20) panelItems.push(`<div class="award-card"><span class="material-icons-round" style="color:var(--success);font-size:28px;">workspace_premium</span><div><div style="font-weight:700;font-size:14px;">Master Menabung</div><div style="font-size:11px;color:var(--text-variant);margin-top:4px;">Tabungan mencapai ${sRate.toFixed(1)}%, melampaui batas aman 20%.</div></div></div>`);
                    if (sRate >= 15 && hasInvestment) panelItems.push(`<div class="award-card"><span class="material-icons-round" style="color:var(--success);font-size:28px;">trending_up</span><div><div style="font-weight:700;font-size:14px;">Investor Disiplin</div><div style="font-size:11px;color:var(--text-variant);margin-top:4px;">Anda aktif mengalokasikan dana ke investasi produktif.</div></div></div>`);
                    if (nRatio <= 45) panelItems.push(`<div class="award-card"><span class="material-icons-round" style="color:var(--success);font-size:28px;">psychology</span><div><div style="font-weight:700;font-size:14px;">Pengelola Keuangan Bijak</div><div style="font-size:11px;color:var(--text-variant);margin-top:4px;">Pengeluaran wajib terkelola hemat di ${nRatio.toFixed(1)}%.</div></div></div>`);
                    if (panelItems.length === 0 && sRate > 0) panelItems.push(`<div class="award-card" style="border-left-color:var(--primary);"><span class="material-icons-round" style="color:var(--primary);font-size:28px;">autorenew</span><div><div style="font-weight:700;font-size:14px;">Sedang Berkembang</div><div style="font-size:11px;color:var(--text-variant);margin-top:4px;">Keuangan pada jalur stabil. Tingkatkan tabungan hingga 20%.</div></div></div>`);
                    if (outRef > inRef) panelItems.push(`<div class="warning-card"><span class="material-icons-round" style="color:var(--danger);font-size:28px;">error_outline</span><div><div style="font-weight:700;font-size:14px;">Risiko Defisit</div><div style="font-size:11px;color:var(--text-variant);margin-top:4px;">Pengeluaran melebihi pemasukan. Evaluasi struktur biaya.</div></div></div>`);
                    if (nRatio > 50) panelItems.push(`<div class="warning-card ${nRatio <= 60 ? 'yellow' : ''}"><span class="material-icons-round" style="color:${nRatio <= 60 ? 'var(--warning)' : 'var(--danger)'};font-size:28px;">shopping_bag</span><div><div style="font-weight:700;font-size:14px;">Kebutuhan Pokok Terlalu Tinggi</div><div style="font-size:11px;color:var(--text-variant);margin-top:4px;">Pengeluaran wajib ${nRatio.toFixed(1)}% dari pemasukan. Tekan belanja rutin.</div></div></div>`);
                    if (wRatio > 30) panelItems.push(`<div class="warning-card ${wRatio <= 40 ? 'yellow' : ''}"><span class="material-icons-round" style="color:${wRatio <= 40 ? 'var(--warning)' : 'var(--danger)'};font-size:28px;">celebration</span><div><div style="font-weight:700;font-size:14px;">Pengeluaran Gaya Hidup Tinggi</div><div style="font-size:11px;color:var(--text-variant);margin-top:4px;">Pengeluaran keinginan ${wRatio.toFixed(1)}% melebihi batas 30%.</div></div></div>`);
                    if (sRate < 10) panelItems.push(`<div class="warning-card"><span class="material-icons-round" style="color:var(--danger);font-size:28px;">trending_down</span><div><div style="font-weight:700;font-size:14px;">Tingkat Menabung Rendah</div><div style="font-size:11px;color:var(--text-variant);margin-top:4px;">Tabungan di bawah 10% (${sRate.toFixed(1)}%). Bahayakan dana darurat.</div></div></div>`);
                    if (Math.abs(diffN) > 10 || Math.abs(diffW) > 10 || Math.abs(diffS) > 10) panelItems.push(`<div class="warning-card yellow"><span class="material-icons-round" style="color:var(--warning);font-size:28px;">compare_arrows</span><div><div style="font-weight:700;font-size:14px;">Alokasi Tidak Sesuai 50/30/20</div><div style="font-size:11px;color:var(--text-variant);margin-top:4px;">Beberapa alokasi melenceng lebih dari 10% dari standar ideal.</div></div></div>`);
                    elAwards.innerHTML = panelItems.join('');
                }

                if (isAnnual) {
                    // Render Annual Trend Line Charts (Income & Expense)
                    renderAnnualIncomeTrendChart(res);
                    renderAnnualCategoryTrendChart(res);
                } else {
                    // Render Monthly Weekly Expense Trend Line Chart
                    renderMonthlyWeeklyExpenseChart(res);
                }

            } // end else (inRef !== 0)

        } catch (err) {
            console.error("Error during data rendering:", err);
            showToast("Gagal memproses data untuk tampilan.", true);
        } finally {
            if (isInitialLoad) {
                const initLdr = document.getElementById('initial-loader');
                if (initLdr) initLdr.classList.add('hidden');
                isInitialLoad = false;
            } else {
                const contentLdr = document.getElementById('content-loader');
                if (contentLdr) contentLdr.classList.add('hidden');
            }
        }
    }

    function renderAnnualCategoryTrendChart(res) {
        const canvas = document.getElementById('annual-category-trend-chart');
        const select = document.getElementById('annual-expense-cat-select');
        if (!canvas || !select) return;

        const catMonthly = res.annualCategoryMonthly || {};
        const categories = Object.keys(catMonthly).sort((a, b) => a.localeCompare(b));

        const previousSelection = select.value;
        let optionsHtml = '<option value="__ALL__">Semua Kategori</option>';
        categories.forEach(cat => {
            optionsHtml += `<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`;
        });
        select.innerHTML = optionsHtml;

        if (previousSelection && (previousSelection === '__ALL__' || categories.includes(previousSelection))) {
            select.value = previousSelection;
        } else {
            select.value = '__ALL__';
        }

        const labels = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

        function updateChart(selectedCategory) {
            const colors = window.getThemeColors ? window.getThemeColors() : {
                text: '#71717A',
                grid: 'rgba(24, 24, 27, 0.08)',
                primary: '#10B981',
                primaryLight: 'rgba(16, 185, 129, 0.1)',
                danger: '#EF4444',
                dangerLight: 'rgba(239, 68, 68, 0.1)'
            };

            let seriesData;
            let seriesLabel;
            if (selectedCategory === '__ALL__') {
                seriesLabel = 'Semua Kategori';
                if (res.monthlyChart && Array.isArray(res.monthlyChart)) {
                    seriesData = res.monthlyChart.map(m => Number(m.out) || 0);
                } else {
                    seriesData = Array(12).fill(0);
                    Object.values(catMonthly).forEach(arr => {
                        arr.forEach((v, i) => { seriesData[i] += (Number(v) || 0); });
                    });
                }
            } else {
                seriesLabel = selectedCategory;
                seriesData = (catMonthly[selectedCategory] || Array(12).fill(0)).map(v => Number(v) || 0);
            }

            const ctx = canvas.getContext('2d');
            const gradient = ctx.createLinearGradient(0, 0, 0, 300);
            gradient.addColorStop(0, colors.dangerLight || 'rgba(239, 68, 68, 0.2)');
            gradient.addColorStop(1, 'rgba(239, 68, 68, 0)');

            if (window.annualCategoryTrendChart) {
                window.annualCategoryTrendChart.data.labels = labels;
                window.annualCategoryTrendChart.data.datasets[0].label = seriesLabel;
                window.annualCategoryTrendChart.data.datasets[0].data = seriesData;
                window.annualCategoryTrendChart.data.datasets[0].borderColor = colors.danger;
                window.annualCategoryTrendChart.data.datasets[0].backgroundColor = gradient;
                window.annualCategoryTrendChart.data.datasets[0].pointBackgroundColor = colors.danger;
                if (window.annualCategoryTrendChart.options.scales) {
                    if (window.annualCategoryTrendChart.options.scales.x) {
                        window.annualCategoryTrendChart.options.scales.x.grid.color = colors.grid;
                        window.annualCategoryTrendChart.options.scales.x.ticks.color = colors.text;
                    }
                    if (window.annualCategoryTrendChart.options.scales.y) {
                        window.annualCategoryTrendChart.options.scales.y.grid.color = colors.grid;
                        window.annualCategoryTrendChart.options.scales.y.ticks.color = colors.text;
                    }
                }
                window.annualCategoryTrendChart.update();
            } else {
                window.annualCategoryTrendChart = new Chart(ctx, {
                    type: 'line',
                    data: {
                        labels: labels,
                        datasets: [{
                            label: seriesLabel,
                            data: seriesData,
                            borderColor: colors.danger,
                            backgroundColor: gradient,
                            fill: true,
                            tension: 0.4,
                            pointRadius: 4,
                            pointHoverRadius: 6,
                            pointBackgroundColor: colors.danger,
                            pointBorderColor: '#ffffff',
                            pointBorderWidth: 1.5
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        interaction: {
                            intersect: false,
                            mode: 'index'
                        },
                        plugins: {
                            legend: {
                                display: true,
                                position: 'top',
                                align: 'end',
                                labels: {
                                    color: colors.text,
                                    usePointStyle: true,
                                    pointStyle: 'circle',
                                    font: { family: 'Outfit', weight: '500' }
                                }
                            },
                            tooltip: {
                                callbacks: {
                                    label: function (context) {
                                        let l = context.dataset.label || '';
                                        if (l) l += ': ';
                                        if (context.parsed.y !== null) {
                                            l += fmt(context.parsed.y);
                                        }
                                        return l;
                                    }
                                }
                            }
                        },
                        scales: {
                            x: {
                                grid: { color: colors.grid },
                                ticks: {
                                    color: colors.text,
                                    font: { family: 'Outfit', weight: '500' }
                                }
                            },
                            y: {
                                beginAtZero: true,
                                grid: { color: colors.grid },
                                ticks: {
                                    color: colors.text,
                                    font: { family: 'Outfit', weight: '500' },
                                    callback: function (val) {
                                        return fmt(val);
                                    }
                                }
                            }
                        }
                    }
                });
            }
        }

        select.onchange = function () {
            updateChart(select.value);
        };

        updateChart(select.value);
    }

    function renderAnnualIncomeTrendChart(res) {
        const canvas = document.getElementById('annual-income-trend-chart');
        if (!canvas) return;

        const incCatMonthly = res.annualIncomeCategoryMonthly || {};
        const norm = {};
        Object.keys(incCatMonthly).forEach(k => {
            norm[k.toLowerCase()] = incCatMonthly[k];
        });

        const gajiData = (norm['gaji'] || Array(12).fill(0)).map(v => Number(v) || 0);
        const tppData = (norm['tpp'] || Array(12).fill(0)).map(v => Number(v) || 0);
        const bonusData = (norm['bonus'] || Array(12).fill(0)).map(v => Number(v) || 0);

        const labels = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

        const colors = window.getThemeColors ? window.getThemeColors() : {
            text: '#71717A',
            grid: 'rgba(24, 24, 27, 0.08)',
            primary: '#10B981',
            primaryLight: 'rgba(16, 185, 129, 0.1)',
            warning: '#F59E0B',
            warningLight: 'rgba(245, 158, 11, 0.1)'
        };
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const bonusColor = isDark ? '#818CF8' : '#6366F1';
        const bonusLight = isDark ? 'rgba(129, 140, 248, 0.15)' : 'rgba(99, 102, 241, 0.1)';

        const ctx = canvas.getContext('2d');

        if (window.annualIncomeTrendChart) {
            window.annualIncomeTrendChart.data.labels = labels;
            window.annualIncomeTrendChart.data.datasets[0].data = gajiData;
            window.annualIncomeTrendChart.data.datasets[0].borderColor = colors.primary;
            window.annualIncomeTrendChart.data.datasets[0].pointBackgroundColor = colors.primary;

            window.annualIncomeTrendChart.data.datasets[1].data = tppData;
            window.annualIncomeTrendChart.data.datasets[1].borderColor = colors.warning;
            window.annualIncomeTrendChart.data.datasets[1].pointBackgroundColor = colors.warning;

            window.annualIncomeTrendChart.data.datasets[2].data = bonusData;
            window.annualIncomeTrendChart.data.datasets[2].borderColor = bonusColor;
            window.annualIncomeTrendChart.data.datasets[2].pointBackgroundColor = bonusColor;

            if (window.annualIncomeTrendChart.options.scales) {
                if (window.annualIncomeTrendChart.options.scales.x) {
                    window.annualIncomeTrendChart.options.scales.x.grid.color = colors.grid;
                    window.annualIncomeTrendChart.options.scales.x.ticks.color = colors.text;
                }
                if (window.annualIncomeTrendChart.options.scales.y) {
                    window.annualIncomeTrendChart.options.scales.y.grid.color = colors.grid;
                    window.annualIncomeTrendChart.options.scales.y.ticks.color = colors.text;
                }
            }
            window.annualIncomeTrendChart.update();
        } else {
            window.annualIncomeTrendChart = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: labels,
                    datasets: [
                        {
                            label: 'Gaji',
                            data: gajiData,
                            borderColor: colors.primary,
                            backgroundColor: colors.primaryLight,
                            fill: false,
                            tension: 0.4,
                            pointRadius: 4,
                            pointHoverRadius: 6,
                            pointBackgroundColor: colors.primary,
                            pointBorderColor: '#ffffff',
                            pointBorderWidth: 1.5
                        },
                        {
                            label: 'TPP',
                            data: tppData,
                            borderColor: colors.warning,
                            backgroundColor: colors.warningLight,
                            fill: false,
                            tension: 0.4,
                            pointRadius: 4,
                            pointHoverRadius: 6,
                            pointBackgroundColor: colors.warning,
                            pointBorderColor: '#ffffff',
                            pointBorderWidth: 1.5
                        },
                        {
                            label: 'Bonus',
                            data: bonusData,
                            borderColor: bonusColor,
                            backgroundColor: bonusLight,
                            fill: false,
                            tension: 0.4,
                            pointRadius: 4,
                            pointHoverRadius: 6,
                            pointBackgroundColor: bonusColor,
                            pointBorderColor: '#ffffff',
                            pointBorderWidth: 1.5
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: {
                        intersect: false,
                        mode: 'index'
                    },
                    plugins: {
                        legend: {
                            display: true,
                            position: 'top',
                            align: 'end',
                            labels: {
                                color: colors.text,
                                usePointStyle: true,
                                pointStyle: 'circle',
                                font: { family: 'Outfit', weight: '500' }
                            }
                        },
                        tooltip: {
                            callbacks: {
                                label: function (context) {
                                    let l = context.dataset.label || '';
                                    if (l) l += ': ';
                                    if (context.parsed.y !== null) {
                                        l += fmt(context.parsed.y);
                                    }
                                    return l;
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            grid: { color: colors.grid },
                            ticks: {
                                color: colors.text,
                                font: { family: 'Outfit', weight: '500' }
                            }
                        },
                        y: {
                            beginAtZero: true,
                            grid: { color: colors.grid },
                            ticks: {
                                color: colors.text,
                                font: { family: 'Outfit', weight: '500' },
                                callback: function (val) {
                                    return fmt(val);
                                }
                            }
                        }
                    }
                }
            });
        }
    }

    function renderMonthlyWeeklyExpenseChart(res) {
        const canvas = document.getElementById('monthly-weekly-expense-chart');
        if (!canvas) return;

        const mIdx = parseInt(document.getElementById('selMonth').value) || 0;
        const yIdx = parseInt(document.getElementById('selYear').value) || new Date().getFullYear();
        const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
        const monthShorts = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        const monthName = months[mIdx] || '';
        const monthShort = monthShorts[mIdx] || '';
        const totalDays = new Date(yIdx, mIdx + 1, 0).getDate();

        // ── Subtitle update ──
        const subtitleEl = document.getElementById('laporan-weekly-subtitle');
        if (subtitleEl) {
            subtitleEl.innerText = `Tren pengeluaran per minggu — ${monthName} ${yIdx}`;
        }

        // ── Build weekly week-day ranges ──
        const weekRanges = [
            { label: `1–7 ${monthShort}`, days: 7 },
            { label: `8–14 ${monthShort}`, days: 7 },
            { label: `15–21 ${monthShort}`, days: 7 },
            { label: `22–28 ${monthShort}`, days: 7 },
            { label: totalDays > 28 ? `29–${totalDays} ${monthShort}` : `—`, days: Math.max(0, totalDays - 28) }
        ];

        // ── Resolve weekly expenses from res or fall back to history ──
        let weekly = res.weeklyExpenses;
        if (!weekly || !Array.isArray(weekly) || weekly.length !== 5) {
            weekly = Array(5).fill(0);
            if (Array.isArray(res.history)) {
                res.history.forEach(item => {
                    const dateStr = String(item[0] || '');
                    const type = normalizeTransactionTypeCode(item[1]);
                    const nominal = Number(item[4]) || 0;
                    if (type === 'expense' && nominal > 0) {
                        const day = parseInt(dateStr.split('/')[0], 10);
                        if (!isNaN(day) && day >= 1 && day <= 31) {
                            const wIdx = Math.min(4, Math.floor((day - 1) / 7));
                            weekly[wIdx] += nominal;
                        }
                    }
                });
            }
        }

        const weeklyNumbers = weekly.map(v => Number(v) || 0);
        const totalWeeklyExp = weeklyNumbers.reduce((a, b) => a + b, 0);
        const hasData = totalWeeklyExp > 0;

        // Active weeks: Minggu 5 is active only if the month has >28 days
        const activeWeeks = [true, true, true, true, totalDays > 28];

        // ── Compute average over active, non-zero weeks ──
        const activeNonZeroVals = weeklyNumbers.filter((v, i) => activeWeeks[i] && v > 0);
        const avgWeekly = activeNonZeroVals.length > 0
            ? activeNonZeroVals.reduce((a, b) => a + b, 0) / activeNonZeroVals.length
            : 0;

        // ── Update total & avg badges ──
        updateDOM('laporanWeeklyTotalVal', totalWeeklyExp, fmt(totalWeeklyExp));
        const avgBadgeEl = document.getElementById('laporan-weekly-avg-badge');
        const avgValEl = document.getElementById('laporanWeeklyAvgVal');
        if (avgBadgeEl) avgBadgeEl.style.display = hasData ? 'block' : 'none';
        if (avgValEl) avgValEl.innerText = fmt(avgWeekly);

        // ── Empty state toggle ──
        const emptyEl = document.getElementById('laporan-weekly-empty');
        const chartWrap = document.getElementById('laporan-weekly-chart-wrap');
        const tilesEl = document.getElementById('laporan-weekly-tiles');
        if (emptyEl) emptyEl.style.display = hasData ? 'none' : 'block';
        if (chartWrap) chartWrap.style.display = hasData ? 'block' : 'none';
        if (tilesEl) tilesEl.style.display = hasData ? 'grid' : 'none';

        // ── Render Weekly Tiles ──
        const tilesContainer = document.getElementById('laporan-weekly-tiles');
        if (tilesContainer) {
            let tilesHtml = '';
            weeklyNumbers.forEach((nom, i) => {
                const isActive = activeWeeks[i];
                const pctOfTotal = totalWeeklyExp > 0 ? (nom / totalWeeklyExp) * 100 : 0;
                const isHighest = nom === Math.max(...weeklyNumbers.filter((_, j) => activeWeeks[j])) && nom > 0;
                const isLowest = nom === Math.min(...weeklyNumbers.filter((_, j) => activeWeeks[j] && weeklyNumbers[j] > 0)) && nom > 0 && activeNonZeroVals.length > 1;

                // Trend badge
                let trendBadge = '';
                if (!isActive) {
                    trendBadge = `<span style="font-size: 10px; font-weight: 700; color: var(--text-variant); background: var(--border); padding: 2px 8px; border-radius: 6px;">N/A</span>`;
                } else if (i === 0) {
                    trendBadge = `<span style="font-size: 10px; font-weight: 700; color: var(--text-variant); background: var(--border); padding: 2px 8px; border-radius: 6px;">Basis</span>`;
                } else {
                    const prev = weeklyNumbers[i - 1];
                    if (prev === 0 && nom === 0) {
                        trendBadge = `<span style="font-size: 10px; font-weight: 700; color: var(--text-variant); background: var(--border); padding: 2px 8px; border-radius: 6px;">—</span>`;
                    } else if (prev === 0 && nom > 0) {
                        trendBadge = `<span style="display:inline-flex;align-items:center;gap:2px;font-size:10px;font-weight:700;color:var(--danger);background:var(--danger-light);padding:2px 8px;border-radius:6px;"><span class="material-icons-round" style="font-size:12px;">trending_up</span> Baru</span>`;
                    } else {
                        const diff = nom - prev;
                        const pct = prev > 0 ? (diff / prev) * 100 : 0;
                        if (diff > 0) {
                            trendBadge = `<span style="display:inline-flex;align-items:center;gap:2px;font-size:10px;font-weight:700;color:var(--danger);background:var(--danger-light);padding:2px 8px;border-radius:6px;"><span class="material-icons-round" style="font-size:12px;">trending_up</span> +${pct.toFixed(1)}%</span>`;
                        } else if (diff < 0) {
                            trendBadge = `<span style="display:inline-flex;align-items:center;gap:2px;font-size:10px;font-weight:700;color:var(--primary);background:var(--primary-light);padding:2px 8px;border-radius:6px;"><span class="material-icons-round" style="font-size:12px;">trending_down</span> ${pct.toFixed(1)}%</span>`;
                        } else {
                            trendBadge = `<span style="font-size:10px;font-weight:700;color:var(--text-variant);background:var(--border);padding:2px 8px;border-radius:6px;">0.0%</span>`;
                        }
                    }
                }

                // Rank badge (highlight highest/lowest)
                const rankBadge = isHighest
                    ? `<span style="font-size:9px;font-weight:700;color:var(--danger);letter-spacing:0.03em;">▲ Tertinggi</span>`
                    : isLowest
                        ? `<span style="font-size:9px;font-weight:700;color:var(--primary);letter-spacing:0.03em;">▼ Terendah</span>`
                        : '';

                // Proportion mini-bar
                const barColor = !isActive
                    ? 'var(--border)'
                    : isHighest
                        ? 'var(--danger)'
                        : 'var(--danger)';
                const barOpacity = !isActive ? 0.3 : 1;
                const miniBar = isActive && totalWeeklyExp > 0
                    ? `<div style="height:3px;background:var(--border);border-radius:2px;margin-top:8px;overflow:hidden;">
                           <div style="height:100%;width:${pctOfTotal.toFixed(1)}%;background:${barColor};border-radius:2px;opacity:${barOpacity};transition:width 0.5s ease;"></div>
                       </div>`
                    : '';

                // Tile dimming for Minggu 5 when inactive
                const tileOpacity = !isActive ? 'opacity: 0.45;' : '';
                const nomColor = !isActive ? 'var(--text-variant)' : isHighest ? 'var(--danger)' : 'var(--text)';

                tilesHtml += `
                    <div style="background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-sm);padding:12px;display:flex;flex-direction:column;justify-content:space-between;gap:4px;${tileOpacity}">
                        <div style="display:flex;justify-content:space-between;align-items:flex-start;">
                            <div>
                                <div style="font-size:11px;font-weight:700;color:var(--text-variant);text-transform:uppercase;">Minggu ${i + 1}</div>
                                <div style="font-size:10px;color:var(--text-variant);margin-top:1px;">${weekRanges[i].label}</div>
                            </div>
                            ${rankBadge ? `<div style="margin-top:2px;">${rankBadge}</div>` : ''}
                        </div>
                        <div>
                            <div style="font-size:14px;font-weight:700;color:${nomColor};white-space:nowrap;">${isActive ? fmt(nom) : '—'}</div>
                            <div style="font-size:10px;color:var(--text-variant);margin-top:2px;">${isActive && totalWeeklyExp > 0 ? pctOfTotal.toFixed(1) + '% dari total' : ''}</div>
                            <div style="margin-top:5px;">${trendBadge}</div>
                            ${miniBar}
                        </div>
                    </div>
                `;
            });
            tilesContainer.innerHTML = tilesHtml;
        }

        // ── Chart data: exclude Minggu 5 label if month ≤28 days ──
        const chartLabels = ['Minggu 1', 'Minggu 2', 'Minggu 3', 'Minggu 4'];
        const chartData = weeklyNumbers.slice(0, 4);
        if (totalDays > 28) {
            chartLabels.push('Minggu 5');
            chartData.push(weeklyNumbers[4]);
        }

        // Average annotation dataset (dashed line)
        const avgLineData = chartLabels.map(() => Math.round(avgWeekly));

        const colors = window.getThemeColors ? window.getThemeColors() : {
            text: '#71717A',
            grid: 'rgba(24, 24, 27, 0.08)',
            danger: '#EF4444',
            dangerLight: 'rgba(239, 68, 68, 0.1)',
            warning: '#F59E0B'
        };

        const ctx = canvas.getContext('2d');
        const gradient = ctx.createLinearGradient(0, 0, 0, 280);
        gradient.addColorStop(0, colors.dangerLight || 'rgba(239, 68, 68, 0.18)');
        gradient.addColorStop(1, 'rgba(239, 68, 68, 0)');

        if (window.monthlyWeeklyExpenseChart) {
            window.monthlyWeeklyExpenseChart.data.labels = chartLabels;
            window.monthlyWeeklyExpenseChart.data.datasets[0].data = chartData;
            window.monthlyWeeklyExpenseChart.data.datasets[0].borderColor = colors.danger;
            window.monthlyWeeklyExpenseChart.data.datasets[0].backgroundColor = gradient;
            window.monthlyWeeklyExpenseChart.data.datasets[0].pointBackgroundColor = colors.danger;
            // Update avg line dataset
            window.monthlyWeeklyExpenseChart.data.datasets[1].data = avgLineData;
            window.monthlyWeeklyExpenseChart.data.datasets[1].borderColor = colors.warning;
            window.monthlyWeeklyExpenseChart.data.datasets[1].pointBackgroundColor = colors.warning;

            if (window.monthlyWeeklyExpenseChart.options.scales) {
                if (window.monthlyWeeklyExpenseChart.options.scales.x) {
                    window.monthlyWeeklyExpenseChart.options.scales.x.grid.color = colors.grid;
                    window.monthlyWeeklyExpenseChart.options.scales.x.ticks.color = colors.text;
                }
                if (window.monthlyWeeklyExpenseChart.options.scales.y) {
                    window.monthlyWeeklyExpenseChart.options.scales.y.grid.color = colors.grid;
                    window.monthlyWeeklyExpenseChart.options.scales.y.ticks.color = colors.text;
                }
            }
            window.monthlyWeeklyExpenseChart.update();
        } else {
            window.monthlyWeeklyExpenseChart = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: chartLabels,
                    datasets: [
                        {
                            label: 'Pengeluaran Mingguan',
                            data: chartData,
                            borderColor: colors.danger,
                            backgroundColor: gradient,
                            fill: true,
                            tension: 0.4,
                            pointRadius: 5,
                            pointHoverRadius: 7,
                            pointBackgroundColor: colors.danger,
                            pointBorderColor: '#ffffff',
                            pointBorderWidth: 2,
                            order: 1
                        },
                        {
                            label: 'Rata-rata',
                            data: avgLineData,
                            borderColor: colors.warning || '#F59E0B',
                            backgroundColor: 'transparent',
                            fill: false,
                            tension: 0,
                            pointRadius: 0,
                            pointHoverRadius: 0,
                            borderDash: [6, 4],
                            borderWidth: 1.5,
                            order: 2
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: {
                        intersect: false,
                        mode: 'index'
                    },
                    plugins: {
                        legend: {
                            display: true,
                            position: 'top',
                            align: 'end',
                            labels: {
                                color: colors.text,
                                usePointStyle: true,
                                pointStyle: 'circle',
                                font: { family: 'Outfit', weight: '500' },
                                filter: (item) => item.text !== 'Rata-rata' || avgWeekly > 0
                            }
                        },
                        tooltip: {
                            callbacks: {
                                title: function (items) {
                                    return items[0] ? items[0].label : '';
                                },
                                label: function (context) {
                                    const idx = context.dataIndex;
                                    const val = context.parsed.y !== null ? context.parsed.y : 0;
                                    if (context.dataset.label === 'Rata-rata') {
                                        return `Rata-rata: ${fmt(val)}`;
                                    }
                                    let label = `Pengeluaran: ${fmt(val)}`;
                                    // % share
                                    if (totalWeeklyExp > 0) {
                                        const share = (val / totalWeeklyExp) * 100;
                                        label += ` (${share.toFixed(1)}% dari total)`;
                                    }
                                    // WoW change
                                    if (idx > 0) {
                                        const prevVal = Number(context.dataset.data[idx - 1]) || 0;
                                        if (prevVal > 0) {
                                            const diff = val - prevVal;
                                            const pct = (diff / prevVal) * 100;
                                            const sign = pct > 0 ? '▲ +' : '▼ ';
                                            label += `\n${sign}${pct.toFixed(1)}% vs Minggu ${idx}`;
                                        }
                                    }
                                    return label;
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            grid: { color: colors.grid },
                            ticks: {
                                color: colors.text,
                                font: { family: 'Outfit', weight: '500' }
                            }
                        },
                        y: {
                            beginAtZero: true,
                            grid: { color: colors.grid },
                            ticks: {
                                color: colors.text,
                                font: { family: 'Outfit', weight: '500' },
                                callback: function (val) {
                                    if (val >= 1000000) return 'Rp ' + (val / 1000000).toFixed(1) + 'jt';
                                    if (val >= 1000) return 'Rp ' + (val / 1000).toFixed(0) + 'rb';
                                    return fmt(val);
                                }
                            }
                        }
                    }
                }
            });
        }
    }
    let isSavingQuick = false;

    function validateQuickRow(value) {
        const val = (value || '').trim();
        if (!val) return { valid: false, error: 'Kosong' };
        const parts = val.split(',').map(p => p.trim());
        if (parts.length < 3 || !parts[0] || !parts[1]) {
            return { valid: false, error: 'Format salah (butuh: Deskripsi, Kategori, Nominal)' };
        }
        const nom = Number(parts[2].replace(/[^\d]/g, ''));
        if (!Number.isFinite(nom) || nom <= 0) return { valid: false, error: 'Nominal tidak valid' };
        return { valid: true };
    }

    function resetQuickInputBox(focusFirst = false) {
        const container = document.getElementById('quick-multi-container');
        if (!container) return;
        const rows = Array.from(container.querySelectorAll('.quick-row'));
        rows.forEach((row, idx) => {
            if (idx > 0) row.remove();
        });
        const firstRow = container.querySelector('.quick-row');
        const firstInput = firstRow ? firstRow.querySelector('.quick-row-input') : null;
        if (firstRow) firstRow.classList.remove('has-error');
        if (firstInput) {
            firstInput.value = '';
            bindQuickRowInput(firstInput);
            if (focusFirst) firstInput.focus();
        }
    }

    async function saveQuickAll() {
        if (isSavingQuick) return;

        const container = document.getElementById('quick-multi-container');
        const rowEls = container ? Array.from(container.querySelectorAll('.quick-row')) : [];

        const transactions = [];
        const invalidRows = [];
        let firstInvalidInput = null;
        let hasAny = false;

        rowEls.forEach((rowEl, idx) => {
            rowEl.classList.remove('has-error');

            if (rowEl.classList.contains('quick-row-separate')) {
                const descEl = rowEl.querySelector('.quick-field-desc');
                const catEl = rowEl.querySelector('.quick-field-cat');
                const nomEl = rowEl.querySelector('.quick-field-nom');
                [descEl, catEl, nomEl].forEach(el => el && el.classList.remove('has-error'));

                const desc = (descEl ? descEl.value : '').trim();
                const cat = (catEl ? catEl.value : '').trim();
                const nomRaw = (nomEl ? nomEl.value : '').trim();
                if (!desc && !cat && !nomRaw) return;
                hasAny = true;

                let rowInvalid = false;
                if (!desc && descEl) {
                    descEl.classList.add('has-error');
                    if (!firstInvalidInput) firstInvalidInput = descEl;
                    rowInvalid = true;
                }
                if (!cat && catEl) {
                    catEl.classList.add('has-error');
                    if (!firstInvalidInput) firstInvalidInput = catEl;
                    rowInvalid = true;
                }
                const nom = Number(nomRaw.replace(/[^\d]/g, ''));
                if ((!nomRaw || !Number.isFinite(nom) || nom <= 0) && nomEl) {
                    nomEl.classList.add('has-error');
                    if (!firstInvalidInput) firstInvalidInput = nomEl;
                    rowInvalid = true;
                }

                if (rowInvalid) {
                    invalidRows.push(idx + 1);
                    rowEl.classList.add('has-error');
                } else {
                    transactions.push({ value: `${desc}, ${cat}, ${nom}` });
                }
                return;
            }

            const inputEl = rowEl.querySelector('.quick-row-input');
            const val = (inputEl ? inputEl.value : '').trim();
            if (!val) return;
            hasAny = true;

            const check = validateQuickRow(val);
            if (!check.valid) {
                invalidRows.push(idx + 1);
                rowEl.classList.add('has-error');
                if (!firstInvalidInput) firstInvalidInput = inputEl;
            } else {
                transactions.push({ value: val });
            }
        });

        if (!hasAny) {
            setSaveStatus('error', 'Tidak ada data', 'Isi minimal satu field transaksi.');
            const firstEl = rowEls[0]?.querySelector('.quick-row-input, .quick-field-desc');
            if (firstEl) firstEl.focus();
            setTimeout(clearSaveStatus, 2500);
            return;
        }

        if (invalidRows.length > 0) {
            setSaveStatus(
                'error',
                `Baris ${invalidRows.join(', ')} tidak valid`,
                'Pastikan setiap baris berformat: Deskripsi, Kategori, Nominal.'
            );
            if (firstInvalidInput) firstInvalidInput.focus();
            setTimeout(clearSaveStatus, 4000);
            return;
        }

        if (transactions.length === 0) {
            setSaveStatus('error', 'Tidak ada transaksi valid', 'Isi minimal satu field dengan format yang benar.');
            setTimeout(clearSaveStatus, 2500);
            return;
        }

        isSavingQuick = true;
        const count = transactions.length;
        const label = count === 1 ? 'transaksi' : `${count} transaksi`;
        setSaveStatus('saving', `Menyimpan ${label}...`);

        // Safety timeout: reset loading state if server never responds within 20s
        const savingGuard = setTimeout(() => {
            if (isSavingQuick) {
                isSavingQuick = false;
                setSaveStatus('error', 'Waktu habis', 'Server tidak merespons. Coba simpan ulang.');
                setTimeout(clearSaveStatus, 3500);
            }
        }, 20000);

        const firstPreview = parseQuickTransactionPreview(transactions[0].value);
        const successDetail = count === 1
            ? [firstPreview.description, firstPreview.category, firstPreview.nominal].filter(Boolean).join(' | ')
            : `${count} transaksi berhasil disimpan`;

        try {
            const res = await callBackend('addBulkTransactions', { transactions }, { timeoutMs: 20000 });
            clearTimeout(savingGuard);
            if (res && res.status === 'success') {
                const savedLabel = res.saved === 1 ? 'Transaksi tersimpan' : `${res.saved} transaksi tersimpan`;
                let detail = successDetail;
                if (res.errors && res.errors.length > 0) {
                    detail += ` | ${res.errors.length} gagal`;
                }
                setSaveStatus('success', savedLabel, detail);
                resetQuickInputBox(true);
                if (res.errors && res.errors.length > 0) {
                    showToast(`${res.errors.length} baris gagal disimpan.`, true);
                }
            } else {
                setSaveStatus('error', 'Gagal menyimpan', (res && res.message) || 'Coba simpan ulang.');
            }
            isSavingQuick = false;
            setTimeout(() => { clearSaveStatus(); fetchData(); }, 2000);
        } catch (err) {
            clearTimeout(savingGuard);
            setSaveStatus('error', 'Error koneksi server', err.message || 'Coba simpan ulang beberapa saat lagi.');
            isSavingQuick = false;
            setTimeout(clearSaveStatus, 3500);
        }
    }

    function saveQuick() {
        saveQuickAll();
    }

    function populateCatFilter(history) {
        const sel = document.getElementById('f-cat');
        if (!sel) return;
        const currentVal = sel.value;

        const cats = [...new Set(
            history.map(row => (row[3] || '').trim()).filter(c => c !== '')
        )].sort();
        sel.innerHTML = '<option value="">Semua Kategori</option>' +
            cats.map(c => `<option value="${c}">${c}</option>`).join('');

        if (cats.includes(currentVal)) sel.value = currentVal;
    }

    function filterTable() {
        const fDate = (document.getElementById('f-date')?.value || '').toLowerCase();
        const fType = (document.getElementById('f-type')?.value || '').toLowerCase();
        const fDesc = (document.getElementById('f-desc')?.value || '').toLowerCase();
        const fCat = (document.getElementById('f-cat')?.value || '');
        const fNom = (document.getElementById('f-nom')?.value || '').toLowerCase();
        const fBudget = (document.getElementById('f-budget')?.value || '').toLowerCase();
        const fTypeKey = fType === 'masuk' ? 'income'
            : fType === 'keluar' ? 'expense'
                : fType === 'internal in' ? 'internal-in'
                    : fType === 'internal out' ? 'internal-out'
                        : fType;

        document.querySelectorAll('#tbl-body tr').forEach(row => {
            const cells = row.querySelectorAll('td');
            if (cells.length < 6) return;
            const date = cells[0].textContent.toLowerCase();
            const type = cells[1].textContent.toLowerCase();
            const typeKey = normalizeTransactionTypeCode(cells[1].textContent);
            const desc = cells[2].textContent.toLowerCase();
            const cat = cells[3].textContent.trim();
            const nom = cells[4].textContent.toLowerCase();
            const budget = cells[5].textContent.toLowerCase();

            const show =
                date.includes(fDate) &&
                (fType === '' || typeKey === fTypeKey) &&
                desc.includes(fDesc) &&
                (fCat === '' || cat === fCat) &&
                nom.includes(fNom) &&
                budget.includes(fBudget);

            row.dataset.filtered = show ? 'false' : 'true';
        });
        updatePagination(1);
    }

    async function openSpreadsheet() {
        try {
            const url = await callBackend('getSpreadsheetUrl');
            if (url) window.open(url, '_blank');
            else alert("Gagal mendapatkan URL spreadsheet.");
        } catch (err) {
            showToast("Gagal mendapatkan URL spreadsheet: " + err.message, true);
        }
    }

    let currentPage = 1;
    let rowsPerPage = 50;

    function updatePagination(page = 1) {
        currentPage = page;
        const allRows = Array.from(document.querySelectorAll('#tbl-body tr'));
        const visibleRows = allRows.filter(row => row.dataset.filtered !== 'true');
        const totalPages = Math.ceil(visibleRows.length / rowsPerPage);

        if (currentPage > totalPages) currentPage = totalPages || 1;

        const startIdx = (currentPage - 1) * rowsPerPage;
        const endIdx = startIdx + rowsPerPage;

        allRows.forEach(row => {
            row.style.display = 'none';
        });

        visibleRows.slice(startIdx, endIdx).forEach(row => {
            row.style.display = '';
        });

        renderPaginationControls(totalPages);
    }

    function renderPaginationControls(totalPages) {
        const container = document.getElementById('pagination-container');
        if (!container) return;

        container.innerHTML = '';
        if (totalPages <= 1) return;

        for (let i = 1; i <= totalPages; i++) {
            const btn = document.createElement('button');
            btn.innerText = i;
            btn.className = i === currentPage ? 'btn-primary' : 'btn-secondary';
            btn.style.padding = '6px 14px';
            btn.style.borderRadius = '14px';
            btn.style.border = '2px solid var(--border)';
            btn.style.fontWeight = '700';
            btn.style.fontSize = '12px';
            btn.style.cursor = 'pointer';
            btn.style.transition = 'transform 150ms ease-in-out, background 150ms, color 150ms';
            if (i !== currentPage) {
                btn.style.background = 'var(--surface)';
                btn.style.color = 'var(--text-variant)';
            } else {
                btn.style.background = 'var(--primary)';
                btn.style.borderColor = 'var(--primary)';
                btn.style.color = '#fff';
                btn.style.boxShadow = 'var(--shadow)';
            }
            btn.onclick = () => updatePagination(i);
            container.appendChild(btn);
        }
    }

    function showEditModal(rowStr) {
        const data = JSON.parse(decodeURIComponent(rowStr));

        document.getElementById('editRow').value = data[6];

        const parts = data[0].split('/');
        if (parts.length === 3) {
            const year = "20" + parts[2];
            const month = parts[1];
            const day = parts[0];
            document.getElementById('editDate').value = `${year}-${month}-${day}`;
        }

        const rawType = String(data[1] || "").trim().toUpperCase();
        let selectedType = "Expense";
        if (['INCOME', 'MASUK', 'PENDAPATAN'].includes(rawType)) selectedType = "Income";
        else if (rawType === 'IN' || rawType === 'INTERNAL IN') selectedType = "IN";
        else if (rawType === 'OUT' || rawType === 'INTERNAL OUT') selectedType = "OUT";
        else if (['EXPENSE', 'KELUAR', 'PENGELUARAN'].includes(rawType)) selectedType = "Expense";

        document.getElementById('editType').value = selectedType;
        document.getElementById('editDesc').value = data[2];
        document.getElementById('editCat').value = data[3];
        document.getElementById('editNom').value = data[4];

        document.getElementById('editModal').classList.remove('hidden');
    }

    function closeEditModal() {
        document.getElementById('editModal').classList.add('hidden');
    }

    async function saveEdit() {
        const row = document.getElementById('editRow').value;
        const date = document.getElementById('editDate').value;
        const type = document.getElementById('editType').value;
        const desc = document.getElementById('editDesc').value;
        const cat = document.getElementById('editCat').value;
        const nom = document.getElementById('editNom').value;

        closeEditModal();
        try {
            const res = await callBackend('updateTransaction', { row, date, type, desc, cat, nom }, { showLoader: true });
            if (res && res.status === 'error') {
                alert("Error: " + res.message);
            } else {
                showToast("Transaksi berhasil diperbarui");
            }
            refreshData();
        } catch (err) {
            showToast("Gagal memperbarui transaksi: " + err.message, true);
        }
    }

    let pendingDeleteTarget = null;
    let isDeletingTrx = false;

    function openDeleteConfirmModal(details) {
        const modal = document.getElementById('deleteConfirmModal');
        if (!modal || isDeletingTrx) return;

        pendingDeleteTarget = details;
        document.getElementById('delDetailDate').textContent = details.date || '-';
        document.getElementById('delDetailType').textContent = details.type || '-';
        document.getElementById('delDetailDesc').textContent = details.desc || '-';
        document.getElementById('delDetailCat').textContent = details.cat || '-';
        document.getElementById('delDetailNom').textContent = details.nom || 'Rp 0';

        modal.classList.remove('hidden');
        const cancelBtn = document.getElementById('btnCancelDelete');
        if (cancelBtn) cancelBtn.focus();
    }

    function closeDeleteConfirmModal() {
        if (isDeletingTrx) return;
        const modal = document.getElementById('deleteConfirmModal');
        if (modal) modal.classList.add('hidden');
        pendingDeleteTarget = null;
    }

    function initDeleteConfirmModal() {
        const modal = document.getElementById('deleteConfirmModal');
        const cancelBtn = document.getElementById('btnCancelDelete');
        const confirmBtn = document.getElementById('btnConfirmDelete');
        if (!modal || modal.dataset.bound === 'true') return;

        if (cancelBtn) cancelBtn.addEventListener('click', closeDeleteConfirmModal);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeDeleteConfirmModal();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
                closeDeleteConfirmModal();
            }
        });

        if (confirmBtn) {
            confirmBtn.addEventListener('click', async () => {
                if (!pendingDeleteTarget || isDeletingTrx) return;
                const { row, triggerBtn } = pendingDeleteTarget;

                isDeletingTrx = true;
                confirmBtn.disabled = true;
                if (cancelBtn) cancelBtn.disabled = true;
                const origConfirmHtml = confirmBtn.innerHTML;
                confirmBtn.innerHTML = '<span class="material-icons-round spin-icon" style="font-size: 18px;">sync</span><span>Menghapus...</span>';

                let origTriggerHtml = null;
                if (triggerBtn) {
                    origTriggerHtml = triggerBtn.innerHTML;
                    triggerBtn.innerHTML = '<span class="material-icons-round spin-icon" style="font-size: 18px;">sync</span>';
                    triggerBtn.disabled = true;
                }

                try {
                    const res = await callBackend('deleteTransaction', { row });
                    if (res && res.status === 'success') {
                        isDeletingTrx = false;
                        closeDeleteConfirmModal();
                        showToast("Transaksi berhasil dihapus");
                        fetchData();
                    } else {
                        showToast((res && res.message) || "Gagal menghapus transaksi", true);
                        if (triggerBtn) {
                            triggerBtn.innerHTML = origTriggerHtml;
                            triggerBtn.disabled = false;
                        }
                    }
                } catch (err) {
                    showToast("Gagal menghapus transaksi: " + err.message, true);
                    if (triggerBtn) {
                        triggerBtn.innerHTML = origTriggerHtml;
                        triggerBtn.disabled = false;
                    }
                } finally {
                    isDeletingTrx = false;
                    confirmBtn.disabled = false;
                    if (cancelBtn) cancelBtn.disabled = false;
                    confirmBtn.innerHTML = origConfirmHtml;
                }
            });
        }
        modal.dataset.bound = 'true';
    }

    function doDelete(row) {
        openDeleteConfirmModal({
            row,
            triggerBtn: null,
            date: '-',
            type: '-',
            desc: '-',
            cat: '-',
            nom: '-'
        });
    }

    function generateMockResult(m, y) {
        return {
            summary: { in: 7500000, out: 4200000, internalIn: 1500000, internalOut: 300000 },
            ratios: { pribadi: 1500000, rumah: 2500000 },
            weeklyExpenses: [950000, 1200000, 850000, 1100000, 100000],
            annualRatios: { pribadi: 15000000, rumah: 24000000 },
            initialBalance: 12500000,
            investmentBalance: 5000000,
            totalInvestasi: 25000000,  // Mock: Budget!N5 Total Dana Investasi
            annualFrequency: 154,
            annualExpenseCount: 130,
            annualExpenseTotal: 30469530,
            annualMonthlyFrequency: [43, 85, 32, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            history: [
                ["05/03/26", "Expense", "Belanja Bulanan, Indomaret", "Konsumsi", 1200000, "-", 2],
                ["04/03/26", "Expense", "Makan Siang", "Konsumsi", 45000, "-", 3],
                ["03/03/26", "IN", "Tabungan Haji", "Saving", 1000000, "saving", 4],
                ["03/03/26", "IN", "Bibit Reksadana", "Saving", 500000, "saving", 5],
                ["02/03/26", "OUT", "Tarik Tabungan Darurat", "Saving", 300000, "saving", 6],
                ["02/03/26", "Income", "Gaji Pokok", "Pekerjaan", 7500000, "7500000", 7]
            ],
            monthlyChart: Array(12).fill(0).map(() => ({ in: Math.random() * 8000000, out: Math.random() * 5000000 })),
            monthlyCategoryRealization: { "Konsumsi": 1245000, "Transportasi": 350000, "Hiburan": 150000 },
            monthlyCategoryTotals: { "Gaji": 7500000, "TPP": 1250000, "Bonus": 500000 },
            monthlyBudgetPribadi: [
                { category: 'Pribadi', budget: 1500000, ratio: '10%' },
                { category: 'Hiburan', budget: 1000000, ratio: '25%' }
            ],
            monthlyBudgetRumah: [
                { category: 'Rumah', budget: 3000000, ratio: '40%' },
                { category: 'Konsumsi', budget: 2000000, ratio: '25%' },
                { category: 'Transportasi', budget: 500000, ratio: '10%' }
            ],
            annualBudgetPribadi: [
                { category: 'Pribadi', budget: 18000000, ratio: '10%' },
                { category: 'Hiburan', budget: 12000000, ratio: '25%' }
            ],
            annualBudgetRumah: [
                { category: 'Rumah', budget: 36000000, ratio: '40%' },
                { category: 'Konsumsi', budget: 24000000, ratio: '25%' },
                { category: 'Transportasi', budget: 6000000, ratio: '10%' }
            ],
            monthlyBudgetRealization: [
                { keterangan: "Konsumsi", ratio: 29.6, budget: 2000000, actual: 1245000, usage: 62.25 },
                { keterangan: "Transportasi", ratio: 8.3, budget: 500000, actual: 350000, usage: 70 },
                { keterangan: "Hiburan", ratio: 3.6, budget: 1000000, actual: 150000, usage: 15 }
            ],
            monthlyTopExpenses: { "Belanja Bulanan, Indomaret": 1200000, "Makan Siang": 45000, "Bensin": 350000, "Ngopi": 150000 },
            budgetLimits: { "Konsumsi": 2000000, "Transportasi": 500000, "Hiburan": 1000000, "Pribadi": 1500000, "Rumah": 3000000 },
            budgetOrder: ["Konsumsi", "Transportasi", "Hiburan", "Pribadi", "Rumah"],
            annualAnalysis: { savings: 0, needs: 4200000, wants: 0, hasInvestment: false },
            monthlyAnalysis: { savings: 1200000, needs: 1245000, wants: 0, hasInvestment: false },
            ytdSummary: { in: 22500000, out: 12600000 },
            ytdRatios: { pribadi: 4500000, rumah: 7500000 },
            ytdAnalysis: { savings: 2000000, needs: 7000000, wants: 3600000, hasInvestment: true },
            ytdCategoryRealization: { "Konsumsi": 3735000, "Transportasi": 1050000, "Hiburan": 450000, "Pribadi": 2000000 },
            ytdCategoryTotals: { "Gaji": 22500000, "TPP": 3750000, "Bonus": 1500000, "Konsumsi": 3735000 },
            ytdBudgetRealization: [
                { keterangan: "Konsumsi", ratio: 29.6, budget: 6000000, actual: 3735000, usage: 62.25 },
                { keterangan: "Transportasi", ratio: 8.3, budget: 1500000, actual: 1050000, usage: 70 },
                { keterangan: "Hiburan", ratio: 3.6, budget: 3000000, actual: 450000, usage: 15 },
                { keterangan: "Pribadi", ratio: 15.9, budget: 4500000, actual: 2000000, usage: 44.4 }
            ],
            ytdBudgetPribadi: [{ keterangan: 'Pribadi', budget: 4500000 }, { keterangan: 'Hiburan', budget: 3000000 }],
            ytdBudgetRumah: [{ keterangan: 'Rumah', budget: 9000000 }, { keterangan: 'Konsumsi', budget: 6000000 }, { keterangan: 'Transportasi', budget: 1500000 }],
            ytdTopExpenses: { "Belanja Bulanan": 3600000, "Makan Siang": 135000, "Bensin": 1050000, "Ngopi": 450000 },
            ytdMonthlyFrequency: [43, 85, 32, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            ytdTotalNominal: 35100000,
            ytdTotalTrxCount: 160,
            annualTotalNominal: 48000000,
            annualTotalTrxCount: 210,
            ytdBudgetLimits: { "Konsumsi": 6000000, "Transportasi": 1500000, "Hiburan": 3000000, "Pribadi": 4500000, "Rumah": 9000000 },
            annualBudgetSummary: { rasioActual: 12600000, rasioBudget: 15000000, rumahActual: 7500000, rumahBudget: 9000000, pribadiActual: 4500000, pribadiBudget: 6000000 },
            annualTotalAset: 37500000,  // Legacy (tidak dipakai lagi untuk KPI Total Aset; dipertahankan untuk kompatibilitas)
            // investasiPortofolio: digunakan untuk menghitung Total Aset = Sisa Saldo + invSaldo
            investasiPortofolio: {
                asset: 20000000,  // Mock: Total aset investasi (N10)
                dana: 5000000,   // Mock: Dana investasi tunai (N11)
                modal: 18000000,  // Mock: Modal / harga beli (N12)
                emas: 8000000,   // Mock: Nilai emas (P14)
                trading: 12000000,  // Mock: Trading saham/crypto/forex (P15)
                profitRatio: 15.5,      // Mock: Profit / Loss Ratio (N1)
                tradingRatio: 12.5,      // Mock: Trading Ratio (N3)
                emasRatio: 5.2,       // Mock: Emas Ratio (N2)
                profitValue: 7000000    // Mock: Profit / Loss Nominal (O1)
            },
            annualCategoryMonthly: {
                "Konsumsi": [1200000, 1100000, 1245000, 1300000, 1150000, 1250000, 1400000, 1350000, 1200000, 1250000, 1300000, 1400000],
                "Transportasi": [350000, 400000, 350000, 300000, 450000, 350000, 400000, 350000, 300000, 400000, 350000, 380000],
                "Hiburan": [150000, 200000, 150000, 100000, 250000, 150000, 200000, 180000, 150000, 220000, 160000, 250000],
                "Pribadi": [500000, 600000, 550000, 500000, 650000, 500000, 550000, 600000, 520000, 580000, 620000, 700000],
                "Rumah": [800000, 850000, 900000, 850000, 800000, 950000, 850000, 900000, 850000, 920000, 880000, 950000]
            },
            annualIncomeCategoryMonthly: {
                "Gaji": [7500000, 7500000, 7500000, 7500000, 7500000, 7500000, 7500000, 7500000, 7500000, 7500000, 7500000, 7500000],
                "TPP": [1250000, 1250000, 1250000, 1250000, 1250000, 1250000, 1250000, 1250000, 1250000, 1250000, 1250000, 1250000],
                "Bonus": [0, 500000, 0, 1000000, 0, 0, 0, 0, 0, 0, 0, 2000000]
            },
            selectedMonth: m,
            selectedYear: y
        };
    }

    /* ── Section Toggle (Hide/Show) ─────────────────────── */
    function initSectionToggles() {
        document.querySelectorAll('.btn-toggle-section').forEach(function (btn) {
            const targetId = btn.getAttribute('data-target');
            if (!targetId) return;
            const content = document.getElementById(targetId);
            if (!content) return;

            // Mark as collapsible
            content.classList.add('section-collapsible');

            // Restore state from sessionStorage
            const stored = sessionStorage.getItem('section-toggle-' + targetId);
            if (stored === 'collapsed') {
                content.classList.add('is-collapsed');
                btn.classList.add('is-collapsed');
            }

            // Wire click
            btn.addEventListener('click', function () {
                const isNowCollapsed = content.classList.toggle('is-collapsed');
                btn.classList.toggle('is-collapsed', isNowCollapsed);
                sessionStorage.setItem(
                    'section-toggle-' + targetId,
                    isNowCollapsed ? 'collapsed' : 'expanded'
                );
            });
        });
    }

    // Initialize toggles when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSectionToggles);
    } else {
        initSectionToggles();
    }
