# Bill Payment Tracker

A responsive web app to record, track and analyse monthly bills, built as an individual project for IMS566 (UiTM).

**Live demo:** https://afiq194.github.io/Afiq-IMS566-bill-payment-tracker/
**Demo login:** username `user`, password `123`

## Features

- **Login and a separate registration form** (with confirm password, show/hide password and a strength hint), with passwords stored as salted SHA-256 hashes (not plain text)
- **Demo data** for the `user` account covering the last 12 months plus next month's upcoming (unpaid) bills, generated from today's date
- **Dashboard** with Paid, Pending and Overdue totals, a status breakdown chart, a 12-month trend chart and the top 5 most expensive bills
- **Year and month filters** that work for any year, and stay the same across the Dashboard, My Bills and Categories pages
- **Full CRUD**: add, view, edit and delete bills
- **Undo** after deleting a bill or marking it as paid
- **Mark as paid** in one click
- **Automatic Overdue status**: an unpaid bill becomes Overdue once its due date has passed
- **Search** by bill name, provider or category
- **Click a column title** (name, provider, amount, due date or status) to order the table, and click again to reverse it
- **Reset Demo Data** button on the demo account's dashboard
- **Categories page** that groups spending by category, with totals per bill
- **Export to CSV** for the selected period
- **Input validation**, such as no empty names and amounts above RM 0
- **Responsive layout**, with the action buttons kept visible on phones

## Tools

HTML, CSS, JavaScript, Bootstrap 5, Chart.js 4, Font Awesome, GitHub Pages

## How the data works

All data is stored in the browser with `localStorage`, so it stays after a refresh or after the browser is closed. The login session uses `sessionStorage`, so closing the tab logs the user out.

Because the data lives in the browser:
- it is only on the device and browser where it was entered
- it is removed if the browser data is cleared or a private window is used

For a real production system, the data and login would move to a server-side database (for example PHP with MySQL).

## Security notes

- Every value shown on the page is escaped first, so text such as `<script>` in a bill name is shown as text and never runs (prevents XSS).
- CSV export adds a `'` in front of cells that start with `=`, `+`, `-` or `@`, so they cannot run as spreadsheet formulas.
- Login checks run in the browser, so this app is a front-end prototype and not a secure system for real financial data.

## Project files

| File | Purpose |
|---|---|
| `index.html` | Login and registration |
| `dashboard.html` | Summary cards and charts |
| `bills-list.html` | Bill table with search, edit, mark as paid, delete with undo, and CSV export |
| `add-new-bill.html` | Add a new bill, or edit one (`?id=...`) |
| `categories.html` | Spending grouped by category |
| `app.js` | Shared logic: storage, dates, filters, validation, password hashing, migration of older saved data |
| `favicon.svg` | Browser tab icon |
| `preview.jpg` | Image shown when the link is shared on WhatsApp, LinkedIn and other apps |

## Version 2 changes

- Bills now use the real due date (any month and year) instead of a fixed January to June 2026 list
- Bills saved by the earlier version are converted automatically, so no data is lost
- Added edit, undo, mark as paid, search, CSV export, automatic overdue status and input validation
- Passwords are now hashed, and all output is escaped against XSS
- Shared code moved into `app.js`
