/*
 * Bill Payment Tracker - shared logic (app.js)
 * Used by every page: login session, bill storage, date handling,
 * period filters (year + month), migration of old data, toasts and helpers.
 */
const App = (function () {
    "use strict";

    const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July",
        "August", "September", "October", "November", "December"];
    const DEFAULT_CATEGORIES = ["Utility", "Telecommunication", "Internet", "Financial Loans",
        "Insurance", "Entertainment", "Home Appliances", "Others"];
    const USERS_KEY = "tracker_users_v2";      // { username: { salt, hash } }
    const OLD_USERS_KEY = "tracker_users";     // old format: { username: "plain password" }
    const FILTER_KEY = "bpt_period_filter";    // shared year/month filter for all pages
    const MIN_YEAR = 2000;
    const MAX_YEAR = 2100;

    /* ---------------- Safe output ---------------- */

    // Escape text before putting it into HTML, so a bill name like
    // <img src=x onerror=alert(1)> is shown as text and never runs (prevents XSS).
    function escapeHtml(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function formatRM(amount) {
        const n = Number(amount) || 0;
        return "RM " + n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    /* ---------------- Dates (no time zone surprises) ---------------- */

    function pad(n) { return String(n).padStart(2, "0"); }

    // Today's date in the user's own time zone, as YYYY-MM-DD.
    function todayISO() {
        const d = new Date();
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }

    function daysInMonth(year, month) { return new Date(year, month, 0).getDate(); }

    // Read "YYYY-MM-DD" by hand (new Date("2026-06-20") is UTC and can shift a day).
    function parseISO(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
        if (!m) return null;
        const y = +m[1], mo = +m[2], d = +m[3];
        if (y < MIN_YEAR || y > MAX_YEAR || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
        return { year: y, month: mo, day: d };
    }

    function isValidISO(iso) { return parseISO(iso) !== null; }

    function formatDate(iso) {
        const p = parseISO(iso);
        return p ? `${p.day} ${MONTHS[p.month - 1]} ${p.year}` : "-";
    }

    function monthFromName(name) {
        const key = String(name || "").trim().slice(0, 3).toLowerCase();
        const idx = MONTHS.findIndex(m => m.toLowerCase() === key);
        return idx === -1 ? 0 : idx + 1;
    }

    /* ---------------- Login session ---------------- */

    function currentUser() { return sessionStorage.getItem("currentUser") || ""; }
    function isLoggedIn() { return sessionStorage.getItem("isLoggedIn") === "true" && currentUser() !== ""; }

    // Every protected page calls this first.
    function requireLogin() {
        if (!isLoggedIn()) {
            window.location.replace("index.html?auth=required");
            return false;
        }
        return true;
    }

    function logout() {
        sessionStorage.removeItem("isLoggedIn");
        sessionStorage.removeItem("currentUser");
        sessionStorage.removeItem(FILTER_KEY);
        window.location.href = "index.html";
    }

    /* ---------------- Passwords (hashed, not plain text) ---------------- */

    function randomSalt() {
        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
    }

    async function sha256Hex(text) {
        const data = new TextEncoder().encode(text);
        const digest = await crypto.subtle.digest("SHA-256", data);
        return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    }

    function readUsers() {
        let users = {};
        try { users = JSON.parse(localStorage.getItem(USERS_KEY)) || {}; } catch (e) { users = {}; }
        return users;
    }

    function writeUsers(users) { localStorage.setItem(USERS_KEY, JSON.stringify(users)); }

    // Moves accounts saved by the old version (plain-text passwords) into the
    // hashed format, then removes the old plain-text list. Also makes sure the
    // demo account (user / 123) exists.
    async function migrateUsers() {
        const users = readUsers();
        let old = null;
        try { old = JSON.parse(localStorage.getItem(OLD_USERS_KEY)); } catch (e) { old = null; }
        if (old && typeof old === "object") {
            for (const [name, plain] of Object.entries(old)) {
                const uname = String(name).toLowerCase();
                if (!users[uname]) {
                    const salt = randomSalt();
                    users[uname] = { salt, hash: await sha256Hex(salt + String(plain)) };
                }
            }
            localStorage.removeItem(OLD_USERS_KEY);
        }
        if (!users.user) {
            const salt = randomSalt();
            users.user = { salt, hash: await sha256Hex(salt + "123") };
        }
        writeUsers(users);
        return users;
    }

    async function verifyLogin(username, password) {
        const users = await migrateUsers();
        const record = users[username];
        if (!record) return "no-account";
        const hash = await sha256Hex(record.salt + password);
        return hash === record.hash ? "ok" : "wrong-password";
    }

    async function registerUser(username, password) {
        const users = await migrateUsers();
        if (users[username]) return "exists";
        const salt = randomSalt();
        users[username] = { salt, hash: await sha256Hex(salt + password) };
        writeUsers(users);
        return "ok";
    }

    function startSession(username) {
        const display = username.charAt(0).toUpperCase() + username.slice(1);
        sessionStorage.setItem("isLoggedIn", "true");
        sessionStorage.setItem("currentUser", display);
    }

    /* ---------------- Bill storage ---------------- */

    function billsKey() { return `storedBills_${currentUser().toLowerCase()}`; }

    function newId() {
        return "b_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
    }

    // Turns any date the old version saved into YYYY-MM-DD.
    // Old formats: "Jan 01, 2026", "June 01, 2026", "2026-06-20", "20/06/2026", "June 2026",
    // or no date at all (then the old "period" field is used: current = June 2026, previous = April 2026).
    function legacyDateToISO(rawDate, period) {
        const s = String(rawDate || "").trim();
        if (isValidISO(s)) return s;
        let m = /^([A-Za-z]+)\s+(\d{1,2}),?\s*(\d{4})$/.exec(s);
        if (m && monthFromName(m[1])) {
            const iso = `${m[3]}-${pad(monthFromName(m[1]))}-${pad(+m[2])}`;
            if (isValidISO(iso)) return iso;
        }
        m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
        if (m) {
            const iso = `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
            if (isValidISO(iso)) return iso;
        }
        m = /^([A-Za-z]+)\s+(\d{4})$/.exec(s);
        if (m && monthFromName(m[1])) return `${m[2]}-${pad(monthFromName(m[1]))}-01`;

        const p = String(period || "").toLowerCase();
        const periodMap = { current: 6, previous: 4 };
        const month = periodMap[p] || monthFromName(p) || 6;
        return `2026-${pad(month)}-01`;
    }

    // Upgrades one bill from the old shape to the new one. Safe to run many times.
    function migrateBill(b) {
        if (b && b.v === 2) return b;
        const rawProvider = String(b.provider || b.category || "").trim();
        let provider = rawProvider || "General";
        let category = "Others";
        if (rawProvider.includes("/")) {
            const parts = rawProvider.split("/");
            provider = parts[0].trim() || "General";
            category = (parts[1] || "").trim() || provider;
        } else if (rawProvider) {
            category = rawProvider;
        }
        // Overdue is now worked out from the due date, so an unpaid bill is stored as "Pending".
        const status = String(b.status || b.billStatus || "Paid").toLowerCase() === "paid" ? "Paid" : "Pending";
        return {
            v: 2,
            id: b.id || newId(),
            name: String(b.name || b.billName || "New Bill").trim(),
            provider,
            category,
            amount: Math.round((parseFloat(b.amount ?? b.billAmount) || 0) * 100) / 100,
            dueDate: legacyDateToISO(b.date || b.billDate || b.dueDate, b.period),
            status,
            createdAt: b.createdAt || new Date().toISOString(),
            updatedAt: b.updatedAt || new Date().toISOString()
        };
    }

    // Demo data for the "user" account: the last 12 months up to this month, plus next
    // month's upcoming bills (not paid yet), so the demo never looks out of date.
    function buildDemoBills() {
        const today = parseISO(todayISO());
        const templates = [
            { name: "Hotlink Postpaid", provider: "Maxis Berhad", category: "Telecommunication", day: 1, amounts: [35] },
            { name: "Coway Water Filter", provider: "Coway Malaysia", category: "Home Appliances", day: 5, amounts: [30] },
            { name: "Netflix", provider: "Netflix", category: "Entertainment", day: 8, amounts: [49], fromIndex: 3 },
            { name: "Maybank Car Loan", provider: "Maybank Islamic", category: "Financial Loans", day: 10, amounts: [191] },
            { name: "AIA Insurance", provider: "AIA Malaysia", category: "Insurance", day: 10, amounts: [115] },
            { name: "Unifi Broadband", provider: "Telekom Malaysia", category: "Internet", day: 15, amounts: [85], fromIndex: 2 },
            { name: "TNB Electricity", provider: "Tenaga Nasional Berhad", category: "Utility", day: 28, amounts: [150, 130, 160, 120, 170, 150] },
            { name: "AKSB Water", provider: "Air Kelantan Sdn Bhd", category: "Utility", day: 28, amounts: [75, 65, 80, 60, 85, 75] },
            { name: "YouTube Premium", provider: "YouTube", category: "Entertainment", day: 3, amounts: [29], fromIndex: 9 }
        ];
        const bills = [];
        const todayStr = todayISO();
        for (let i = 0; i <= 12; i++) {   // i = 11 is this month, i = 12 is next month
            let y = today.year, m = today.month - (11 - i);
            while (m < 1) { m += 12; y -= 1; }
            while (m > 12) { m -= 12; y += 1; }
            templates.forEach(t => {
                if (t.fromIndex !== undefined && i < t.fromIndex) return;
                const due = `${y}-${pad(m)}-${pad(Math.min(t.day, daysInMonth(y, m)))}`;
                // Past bills are paid, except two bills of this month that are left unpaid:
                // they show as Overdue once their due date (1st and 5th) has passed.
                let status = due < todayStr && i < 12 ? "Paid" : "Pending";
                if (i === 11 && (t.name === "Hotlink Postpaid" || t.name === "Coway Water Filter")) status = "Pending";
                bills.push({
                    v: 2, id: newId(), name: t.name, provider: t.provider, category: t.category,
                    amount: t.amounts[i % t.amounts.length], dueDate: due, status,
                    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
                });
            });
        }
        return bills;
    }

    function loadBills() {
        const key = billsKey();
        let raw = null;
        try { raw = JSON.parse(localStorage.getItem(key)); } catch (e) { raw = null; }
        if (!Array.isArray(raw)) {
            const fresh = currentUser().toLowerCase() === "user" ? buildDemoBills() : [];
            saveBills(fresh);
            return fresh;
        }
        const needsMigration = raw.some(b => !b || b.v !== 2);
        const bills = raw.filter(Boolean).map(migrateBill);
        if (needsMigration) saveBills(bills);
        return bills;
    }

    function isDemoUser() { return currentUser().toLowerCase() === "user"; }

    // Puts the demo account's bills back to the original sample data.
    function resetDemoData() {
        if (!isDemoUser()) return false;
        sessionStorage.removeItem(FILTER_KEY);
        return saveBills(buildDemoBills());
    }

    function saveBills(bills) {
        try {
            localStorage.setItem(billsKey(), JSON.stringify(bills));
            return true;
        } catch (e) {
            toast("Could not save. Your browser storage may be full or blocked.", { type: "error" });
            return false;
        }
    }

    function getBill(id) { return loadBills().find(b => b.id === id) || null; }

    function upsertBill(bill) {
        const bills = loadBills();
        const idx = bills.findIndex(b => b.id === bill.id);
        if (idx === -1) bills.push(bill); else bills[idx] = bill;
        return saveBills(bills);
    }

    function deleteBill(id) {
        const bills = loadBills();
        const idx = bills.findIndex(b => b.id === id);
        if (idx === -1) return null;
        const [removed] = bills.splice(idx, 1);
        saveBills(bills);
        return { bill: removed, index: idx };
    }

    function restoreBill(deleted) {
        const bills = loadBills();
        if (bills.some(b => b.id === deleted.bill.id)) return;
        bills.splice(Math.min(deleted.index, bills.length), 0, deleted.bill);
        saveBills(bills);
    }

    // Paid stays Paid. An unpaid bill becomes Overdue once its due date has passed.
    function effectiveStatus(bill) {
        if (bill.status === "Paid") return "Paid";
        return bill.dueDate < todayISO() ? "Overdue" : "Pending";
    }

    // Checks the form data. Returns a list of problems (empty = valid).
    function validateBill(data) {
        const errors = [];
        if (!data.name || !data.name.trim()) errors.push("Bill name is required.");
        if (data.name && data.name.trim().length > 60) errors.push("Bill name must be 60 characters or fewer.");
        if (!data.provider || !data.provider.trim()) errors.push("Provider is required.");
        if (!data.category || !data.category.trim()) errors.push("Category is required.");
        const amt = Number(data.amount);
        if (!isFinite(amt) || amt <= 0) errors.push("Amount must be more than RM 0.");
        if (amt > 1000000) errors.push("Amount looks too large (max RM 1,000,000).");
        if (!isValidISO(data.dueDate)) errors.push(`Please choose a valid due date between ${MIN_YEAR} and ${MAX_YEAR}.`);
        return errors;
    }

    function allCategories() {
        const set = new Set(DEFAULT_CATEGORIES);
        loadBills().forEach(b => b.category && set.add(b.category));
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }

    /* ---------------- Period filter (shared by all pages) ---------------- */

    function savedPeriod() {
        let saved = null;
        try { saved = JSON.parse(sessionStorage.getItem(FILTER_KEY)); } catch (e) { saved = null; }
        if (!saved) return null;
        const year = +saved.year, month = +saved.month;
        if (!(year >= MIN_YEAR && year <= MAX_YEAR) || !(month >= 0 && month <= 12)) return null;
        return { year, month };
    }

    function setPeriod(year, month) {
        sessionStorage.setItem(FILTER_KEY, JSON.stringify({ year: +year, month: +month }));
    }

    // Only years that actually have bills (newest first). Empty if the user has no bills yet.
    function availableYears(bills) {
        const years = new Set();
        bills.forEach(b => { const p = parseISO(b.dueDate); if (p) years.add(p.year); });
        return Array.from(years).sort((a, b) => b - a);
    }

    // Picks the period to show. Keeps the user's last choice if that year still has bills,
    // otherwise uses this year (if it has bills) or the closest year that has bills.
    // Returns null when there are no bills at all.
    function resolvePeriod(bills) {
        const years = availableYears(bills);
        if (years.length === 0) return null;
        const saved = savedPeriod();
        if (saved && years.includes(saved.year)) return saved;
        const thisYear = parseISO(todayISO()).year;
        const pastOrNow = years.filter(y => y <= thisYear);
        const year = years.includes(thisYear) ? thisYear : (pastOrNow.length ? pastOrNow[0] : years[years.length - 1]);
        const period = { year, month: 0 };
        setPeriod(period.year, period.month);
        return period;
    }

    function getPeriod() { return resolvePeriod(loadBills()); }

    function inPeriod(bill, period) {
        if (!period) return false;
        const p = parseISO(bill.dueDate);
        if (!p || p.year !== period.year) return false;
        return period.month === 0 || p.month === period.month;
    }

    // Short label for the period chip, e.g. "Jan - Dec 2026" or "June 2026".
    function periodLabel(period) {
        if (!period) return "No bills yet";
        return period.month === 0 ? `Jan \u2013 Dec ${period.year}` : `${MONTHS_FULL[period.month - 1]} ${period.year}`;
    }

    // Fills the Year and Month dropdowns and calls onChange when they change.
    // Returns the period to show, or null when the user has no bills yet.
    function setupPeriodFilter(yearSelect, monthSelect, bills, onChange) {
        const period = resolvePeriod(bills);
        // No bills yet: hide the Year and Month filters until the first bill is added.
        yearSelect.parentElement.classList.toggle("d-none", !period);
        if (!period) return null;
        yearSelect.innerHTML = availableYears(bills).map(y => `<option value="${y}">${y}</option>`).join("");
        yearSelect.value = String(period.year);
        monthSelect.innerHTML = `<option value="0">All Months</option>` +
            MONTHS_FULL.map((name, i) => `<option value="${i + 1}">${name}</option>`).join("");
        monthSelect.value = String(period.month);

        const handler = () => {
            setPeriod(yearSelect.value, monthSelect.value);
            onChange({ year: +yearSelect.value, month: +monthSelect.value });
        };
        yearSelect.onchange = handler;
        monthSelect.onchange = handler;
        return period;
    }

    // Monthly totals for one year: { Paid: [12], Pending: [12], Overdue: [12], total: [12] }
    function monthlyTotals(bills, year) {
        const out = { Paid: Array(12).fill(0), Pending: Array(12).fill(0), Overdue: Array(12).fill(0), total: Array(12).fill(0) };
        bills.forEach(b => {
            const p = parseISO(b.dueDate);
            if (!p || p.year !== year) return;
            const s = effectiveStatus(b);
            out[s][p.month - 1] += b.amount;
            out.total[p.month - 1] += b.amount;
        });
        return out;
    }

    /* ---------------- CSV export ---------------- */

    // A cell starting with = + - @ could run as a formula in Excel, so it gets a ' in front.
    function csvCell(value) {
        let s = String(value ?? "");
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return `"${s.replace(/"/g, '""')}"`;
    }

    function exportCSV(bills, fileName) {
        const header = ["Bill Name", "Provider", "Category", "Amount (RM)", "Due Date", "Status"];
        const rows = bills.map(b => [b.name, b.provider, b.category, b.amount.toFixed(2), b.dueDate, effectiveStatus(b)]);
        const csv = [header, ...rows].map(r => r.map(csvCell).join(",")).join("\r\n");
        const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    /* ---------------- Toast messages (instead of alert pop-ups) ---------------- */

    function toast(message, options = {}) {
        let box = document.getElementById("bpt-toast-box");
        if (!box) {
            box = document.createElement("div");
            box.id = "bpt-toast-box";
            box.setAttribute("aria-live", "polite");
            box.style.cssText = "position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:2000;display:flex;flex-direction:column;gap:8px;width:max-content;max-width:92vw;";
            document.body.appendChild(box);
        }
        const colors = { success: "#059669", error: "#e11d48", info: "#1e293b" };
        const item = document.createElement("div");
        item.setAttribute("role", "status");
        item.style.cssText = `background:${colors[options.type] || colors.info};color:#fff;padding:12px 16px;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.18);display:flex;align-items:center;gap:16px;font-size:14px;font-weight:500;`;
        const text = document.createElement("span");
        text.textContent = message;
        item.appendChild(text);

        let timer = null;
        const close = () => { clearTimeout(timer); item.remove(); };
        if (options.actionLabel && typeof options.onAction === "function") {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = options.actionLabel;
            btn.style.cssText = "background:rgba(255,255,255,.18);color:#fff;border:none;border-radius:8px;padding:6px 12px;font-weight:700;cursor:pointer;";
            btn.onclick = () => { close(); options.onAction(); };
            item.appendChild(btn);
        }
        box.appendChild(item);
        timer = setTimeout(close, options.duration || 4000);
        return close;
    }

    // Shows a message saved before moving to another page (e.g. "Bill added").
    function flash(message, type) { sessionStorage.setItem("bpt_flash", JSON.stringify({ message, type })); }
    function showFlash() {
        let f = null;
        try { f = JSON.parse(sessionStorage.getItem("bpt_flash")); } catch (e) { f = null; }
        sessionStorage.removeItem("bpt_flash");
        if (f && f.message) toast(f.message, { type: f.type || "success" });
    }

    /* ---------------- Page setup ---------------- */

    function initPage() {
        document.querySelectorAll("[data-current-year]").forEach(el => { el.textContent = new Date().getFullYear(); });
        document.querySelectorAll("[data-logout]").forEach(el => el.addEventListener("click", logout));
        showFlash();
    }

    return {
        MONTHS, MONTHS_FULL, escapeHtml, formatRM, todayISO, parseISO, isValidISO, formatDate,
        currentUser, isLoggedIn, requireLogin, logout, verifyLogin, registerUser, startSession, migrateUsers,
        newId, loadBills, saveBills, isDemoUser, resetDemoData, getBill, upsertBill, deleteBill, restoreBill, effectiveStatus, validateBill,
        allCategories, getPeriod, setPeriod, resolvePeriod, availableYears, inPeriod, periodLabel, setupPeriodFilter, monthlyTotals,
        exportCSV, toast, flash, initPage
    };
})();
