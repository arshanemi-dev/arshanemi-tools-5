import { RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { defaultTabFilters } from './defaultTabFilters';
import { MEESHO_EXCHANGE_FORMULA, MEESHO_RETURN_FORMULA, MEESHO_UNSETTLED_AMOUNT_FORMULA, MEESHO_UNSETTLED_ORDER_FORMULA, MEESHO_UPLOAD_RULE } from './meeshoRules';
import { MEESHO_ORDER_DATE_RULE } from './orderDates';
import { FLIPKART_ALL_ORDERS_RULE, FLIPKART_COST_RULE, FLIPKART_RTO_PERCENT_RULE, FLIPKART_UPLOAD_RULE } from './flipkartRules';
import { MYNTRA_COLUMNS_RULE } from './myntraColumns';
import { MYNTRA_COPY_RULE, MYNTRA_DELIVERED_COST_RULE, MYNTRA_DELIVERED_RULE, MYNTRA_EXCHANGE_RULE, MYNTRA_ITEM_COST_RULE, MYNTRA_LOST_RULE, MYNTRA_NET_ORDER_RULE, MYNTRA_NO_TAX_RULE, MYNTRA_PAYMENT_RULE, MYNTRA_REFUND_RULE, MYNTRA_TAX_FORMULAS, MYNTRA_TAX_RULE, MYNTRA_UNSETTLED_RULE, MYNTRA_UPLOAD_RULE, myntraUnsettledFormula, MYNTRA_ORDER_DATE_RULE, MYNTRA_LINE_RULE, MYNTRA_SALE_RULE } from './myntraRules';
import { LOW_SETTLEMENT_AMOUNT_RULE } from './lowSettlementAmountFix';
import { FLIPKART_EXCHANGE_RULE, FLIPKART_LOST_RULE, FLIPKART_NET_ORDER_RULE } from './flipkartLostExchangeFix';
import { ACCOUNT_NAME_KEY, LOW_SETTLEMENT_KEY, REVIEW_KEY, REVIEW_REASON_KEY } from '@/data/fixedHeaders';
import { combineOf } from './combineMode';
import { explainFormula } from './formulaGuide';
import { aggregateCalls } from './formula';
import { overviewLevelIds } from './overviewTree';
import { accountsMarketplace, tabMarketplace } from './tabMarketplace';

// The words of the Rules page (components/dashboard/RulesPage.jsx): what
// every filter, tab and header does, read off the LIVE template — a formula,
// a mapping or a Total rule changed in Template Settings changes the page by
// itself. Only the fixed rules (FILTER_RULES) are written out by hand: when
// one of them is changed in the code, change it here too. Pure.

// ── the fixed rules ───────────────────────────────────────────────────────
// `where` = the file that does it.
export const FILTER_RULES = {
  date: {
    title: 'Date filter',
    intro: 'Is the date filter always on the Order Date? For every order, yes — except on the Banking tab, which goes by the Payment Date. Only a line that has no Order Date uses another date.',
    rules: [
      ['An order goes by its Order Date', 'In both switches — Settlement Date Wise and Order Date Wise. The payment date does not move an order to another month.'],
      ['The Order Date is the FIRST one', 'If any uploaded sheet gives an earlier Order Date for the same Order Id, that one is used. Meesho too: always the smallest date (see Meesho rules › Order Date: always the smallest date).'],
      ['A line with no Order Date (Ads, storage, claims…)', 'Settlement Date Wise: it goes by the payment date saved with the line. If the line has none, it is shown for every date. Order Date Wise: it goes by its Transaction Durations (the day the ads ran), and by the paid day only when it has none.'],
      ['Myntra: a payment of an order not uploaded', 'It is left out of every picked date range. It does not go by its payment date (see Myntra rules › Dates).'],
      ['A line with no date at all', 'It is always shown, whatever dates are picked. Each tab’s page here says how many such rows there are now.'],
      ['Both end dates are included', '01/10 to 31/10 takes 1 October and 31 October too.'],
      ['Your Default From Date (Position Settings › Default Date)', 'Each user can set their own Default From Date. Nothing dated before it is shown — on any tab, Title Card, graph, Download PDF/Excel or saved report — whatever the Date filter says: a preset or range that reaches further back starts on it, and the Date filter can’t pick an earlier day. The date used is the same one as above (Order Date; Banking: Payment Date). Uploads still save every row; rows before it are only not shown. A line with no date at all is still shown. Empty = no limit.'],
      ['Upload, Low Settlement and Pending Settlement tabs', 'They have no switch. They always work Settlement Date Wise.'],
      ['Banking tab: Payment Date', 'The Banking tab has no switch and always works by the day the money was PAID, not the Order Date: the row’s settlement / payout date, else its Transaction Date (Meesho: Payment Date; an Ads line: its Deduction Date), else its Transaction Durations. Only a line with none of these (an order not paid yet) goes by its Order Date. Example: 336210777323873600_1 — ordered 28-09-2026, paid 19-10-2026 (AXISCN1505868087) → in Banking it is in October.'],
    ],
    where: ['lib/profitLoss/resolveTemplate.js — rowDateReader', 'lib/profitLoss/orderDates.js — withFirstOrderDates', 'lib/profitLoss/dateRanges.js — clampRangeToMin'],
  },
  account: {
    title: 'Account Name filter',
    intro: 'Account Name is “Marketplace_Brand”, put on every row when the file is uploaded (for example Meesho_Freelax).',
    rules: [
      ['All accounts picked', 'Every account’s rows are counted.'],
      ['Some accounts picked', 'Only their rows are counted — in the Title Cards, the graphs and the table alike.'],
      ['On a marketplace’s own tab', 'The list shows only that marketplace’s accounts. If none of the picked accounts belong to it, all of its accounts are shown.'],
      ['The same Order Id in two accounts', 'Two orders. Accounts are never mixed.'],
    ],
    where: ['lib/profitLoss/tabMarketplace.js', 'lib/profitLoss/resolveTemplate.js — companyMatches'],
  },
  neft: {
    title: 'NEFT wise',
    intro: 'Money the marketplace pays or takes that belongs to no order: ads, storage, recall, fines, claims. It has a payment (Transaction-Id) but no Order-Id.',
    rules: [
      ['Which lines', 'Lines of the payment file with no Order-Id, from the sheets mapped below.'],
      ['Not counted as orders', 'They never add to All Orders, Dispatch Order or any other order count.'],
      ['A line with no Transaction-Id', 'It takes the Transaction-Id of the payment made on its Transaction Date, in the same account. No payment that day: the next one within 7 days, else the last one within 7 days before.'],
      ['Where they are hidden', 'Tabs whose levels are SKU ID or Order-Id hide them, because they have neither. They are in the NEFT Wise Deductions and Banking tabs.'],
    ],
    where: ['lib/profitLoss/nonOrderRows.js', 'lib/profitLoss/txnByPaymentDate.js'],
    headers: ['NEFT Wise Deductions', 'NEFT Wise Tax', 'Bank/NEFT Settlement', 'Deduction Id', 'NEFT Sheet/Id', 'Transaction Durations'],
  },
  order: {
    title: 'Order wise',
    intro: 'Everything that belongs to an Order-Id: the counts, the settlement and the profit.',
    rules: [
      ['One Order-Id is one order', 'It is counted once, even when it is on many rows (several payments, sizes or an exchange). …_1 and …_2 are two orders.'],
      ['An order not paid yet', 'It has no Transaction-Id. It is counted and shown in every order tab, the same as a paid order. No tab filters it out for having no transaction.'],
      ['Only Pending Settlement picks unpaid orders', 'It shows only the orders with a Pending Order Id: not paid yet, and its last status is not Cancelled or RTO_COMPLETE.'],
      ['Money', 'Every payment of the order is added: the sale, its return and later corrections.'],
      ['Product cost', 'Taken once per order from your SKU Cost sheet, by SKU and Size.'],
      ['No product cost for RTO, Cancelled or Customer Return (every marketplace)', 'An order whose Status is RTO (RTO, RTO_COMPLETE…), Cancelled or Customer Return (Return) never takes a product cost: its Product Cost, Product GST In and Final Product Cost are blank on every row of it, so they are not in any total, card or P&L. One row of the order saying RTO or Return is enough (Meesho: Meesho_Status, Payment File first; Flipkart: the Order Report’s order_item_status only — RETURN_REQUESTED takes it off too, see Flipkart rules). Cancelled takes the cost off only when no line of the order says Delivered, Shipped or Exchange — one size Cancelled and another Delivered (a size changed) keeps its cost. Its Office Expense (Per Order) and Min Payout stay. A Meesho Lost order keeps its product cost — the product is not back with you. Exchange and Delivered orders keep theirs.'],
    ],
    where: ['lib/profitLoss/sharedOrders.js', 'lib/profitLoss/skuCosts.js'],
    headers: ['All Orders', 'Cancelled', 'Dispatch Order', 'RTO', 'Customer Return', 'Exchange', 'Lost', 'Delivered', 'Net Order', 'Unsettled Order', 'Order Wise Settlement', 'Dispatch Amount', 'Return Amount', 'Net Sales', 'P&L Before EXP', 'P&L Before Tax', 'Tax Ledger', 'Order Wise P&L'],
  },
  rows: {
    title: 'How sheets are joined',
    intro: 'What happens to the rows of your sheets before any filter.',
    rules: [
      ['A row is unique by', 'Account Name + SKU + Size + Order-Id + Transaction-Id.'],
      ['Total row: at most 2 decimals (every tab)', 'Every number in a table’s Total row shows at most 2 digits after the point: 1234.57, never 1234.568. It is worked out exactly first and rounded only at the end, so a tiny leftover is 0, never -0.003. Example: Meesho Total MP Fees — Meesho’s Payment File writes some amounts with 5 decimals (234.84002) but the settlement with 2 (234.84), which left -0.00284 in October → the Total row shows 0. Table cells and Title Cards still show up to 3 decimals; a formula reading TOTAL([X]) uses the exact value.'],
      ['Orders file and Payment file', 'Rows of the same Order-Id are joined into one. The order file gives size and status, the payment file gives the money.'],
      ['Two different Transaction-Ids', 'Two payments. They are never joined, so no money is lost.'],
      ['Many files at once, any type', 'Pick all files together (100 or more) with All Files, or on any upload button. Each file’s type is told by its columns: it must have every column its type uses, and of the types it fits, the one most like it is used. All files are read first, joined together, and then added and saved in one go. Order files are added first, then the others, oldest first, so the newest copy of a row is kept. The very same file picked twice is used once. The window lists how many files of each type were added, and each file that was not, with the reason. A file of another marketplace is not added: pick that marketplace first. If the coins for the upload are refused, no file is added.'],
      ['When a file is refused at upload', 'Only when a column the dashboard uses — one mapped to a header in Template Settings — is not in the file. A column that is not mapped may be missing: marketplaces change those. Example: Myntra’s Payment file has Shipping_Fee and Logistics_Commission in October, and delivery_charges and convenience_fee from November; both are accepted. A refused file adds nothing, and a message names it. (A file type with nothing mapped yet must have all its saved columns.)'],
      ['The same file uploaded again', 'The new row replaces the old one. It is not counted twice.'],
      ['An exchange with two order lines and several payments', 'The first payment goes with the order lines, the others stay rows of their own.'],
      ['Upload order', 'It does not matter which file comes first, when payment files are uploaded together or oldest month first.'],
    ],
    where: ['lib/profitLoss/mergeRows.js', 'lib/profitLoss/rowIdentity.js', 'lib/profitLoss/sortUpload.js'],
  },
  meesho: {
    title: 'Meesho rules',
    intro: 'Rules for Meesho only. Flipkart, Myntra and Amazon are not changed by them. Meesho has two files: the Order File (one line per size, status in “Reason for Credit Entry”) and the Payment File (one row per payment, status in “Live Order Status”).',
    rules: [
      ['Which status is read', 'Meesho_Status reads the Payment File’s Live Order Status first. When the order has no payment, it reads the Order File’s Reason for Credit Entry. The two Lost rules below come before both.'],
      ['LOST in the Order File → Lost', 'When the Order File says LOST for an order, the order is Lost. Every row of it shows Lost, even when the Payment File says RTO or Cancelled. Example: 337001592883442688_1 — Order File LOST, Payment File RTO (October) and Cancelled (November) — is counted only in Lost.'],
      ['RTO or Cancelled, but paid → Lost', 'When the Order File says RTO (RTO_COMPLETE) or CANCELLED for an order, its Payment File rows with status RTO or Cancelled are added up. More than ₹0 means Meesho paid for it (it was lost on the way back), so the order is Lost. ₹0 or less: it stays RTO / Cancelled.'],
      ['The whole order', 'A Lost order is Lost on every row it has (each size, each payment), so it is counted once, only in Lost — never in RTO or Cancelled too.'],
      ['Exchange (Exchange header only)', 'An order is an Exchange when its Payment File status is Exchange OR its Order File status is DOOR_STEP_EXCHANGED. Example: 337235806179107585_1 — Payment File Return (₹-314), Order File DOOR_STEP_EXCHANGED — is counted in Exchange.'],
      ['Exchange does not change Status', 'Only the Exchange header counts it this way. Meesho_Status, Customer Return and every other header still read the status as above, so an order like 337235806179107585_1 is in Customer Return too.'],
      ['Exchange formula used', `Meesho_Exchange is worked out as ${MEESHO_EXCHANGE_FORMULA}, in place of the formula in Template Settings. “Meesho Exchange Order” is a hidden value: Yes on every row of an Exchange order.`],
      ['Customer Return: Payment File first (Customer Return header only)', 'For Meesho_Customer Return, a row’s status is its Payment File status (Live Order Status) first. Only when the row has no Payment File status is its Order File status (Reason for Credit Entry) used. An order is a Customer Return when one of its rows says Return.'],
      ['Customer Return is not changed by other rules', 'The Lost and Exchange rules do not change it: an order whose payment says Return is a Customer Return even when it is also Lost or an Exchange. It does not change Status or any other header either.'],
      ['Customer Return formula used', `Meesho_Customer Return is worked out as ${MEESHO_RETURN_FORMULA}, in place of the formula in Template Settings. “Meesho Return Order” is a hidden value: Yes on a row whose Payment File status (else Order File status) is Return.`],
      ['Unsettled order — in short', 'A Meesho order is an unsettled order when NO row of it (same Account Name + Order-Id) has a Transaction-Id, and it is not Cancelled. RTO, RTO_COMPLETE and Return also count as settled (see below). Its price goes into Unsettled Amount; the order counts once in Unsettled Order.'],
      ['Unsettled: not Cancelled, RTO or Return (Unsettled Amount and Unsettled Order only)', 'A line with no Transaction-Id counts only when its Meesho_Status is not Cancelled, not RTO (RTO, RTO_COMPLETE…) and not Return. Those are treated as settled: they are not waiting for a payment.'],
      ['Unsettled: by the whole order', 'If any row of the order has a Transaction-Id, Meesho paid it, so no row of that order is unsettled — even an Order File line saved apart from its payment. Only an order with no Transaction-Id on any row stays unsettled.'],
      ['Unsettled: payment not uploaded', 'The dashboard knows an order is paid only from an uploaded Payment File row with a Transaction-Id. If that row is not uploaded, the order stays unsettled even when Meesho paid it. Example: 336762649296713220_1 (DOOR_STEP_EXCHANGED, 05-10-2026, ₹289) — Meesho paid it (AXISCN1505868087, 19-10-2026), but while its payment row is not saved in the account it is an unsettled order. Upload its Payment File and it is settled.'],
      ['Upload adds every row', 'There is no date filter when you upload: every row of every sheet is added and saved. Rows skipped by the old From Date box (removed on 2026-12-24) were never saved — upload that sheet again. Example: 336154791614003008_1 — its payments AXISCN1496017381 and AXISCN1505868087 (dated 28-09-2026) come in with the October Payment File; then the order is settled and goes by its smallest date, 28-09-2026.'],
      ['Unsettled Amount formula used', `Meesho_Unsettled Amount is worked out as ${MEESHO_UNSETTLED_AMOUNT_FORMULA}, in place of the formula in Template Settings. The price is the Payment File’s Listing Price (Incl. taxes), else the Order File’s Supplier Discounted Price — an unpaid order has no payment, so it is the Order File’s.`],
      ['Unsettled Order formula used', `Meesho_Unsettled Order is worked out as ${MEESHO_UNSETTLED_ORDER_FORMULA}, in place of the formula in Template Settings. Each Order-Id is counted once.`],
      ['Order Date: always the smallest date', `${MEESHO_ORDER_DATE_RULE} Example: 336210777323873600_1 — Order File 04-10-2026 (DOOR_STEP_EXCHANGED), Payment File 28-09-2026 → its Order Date is 28-09-2026 (September). This needs both rows saved: while only the Order File row is saved, 04-10-2026 is the only date the dashboard knows.`],
      ['Exchange date', 'An Exchange order goes by its smallest date too (rule above): an order placed in September and exchanged in October is counted in September.'],
      ['Counts by Order-Id', 'Cancelled, RTO, Lost, Exchange and Customer Return count each Order-Id once. Two cancelled sizes of one order are 1 cancelled order.'],
      ['Your saved rows are not changed', 'These rules are worked out when the numbers are made. The rows saved in your account stay as you uploaded them.'],
      ['Upload File & Cost Sheet tab', MEESHO_UPLOAD_RULE],
    ],
    where: ['lib/profitLoss/meeshoRules.js — withMeeshoRules, withMeeshoHeaders, meeshoUploadRows', 'lib/profitLoss/calculationTasks.js — pricedOptions, withMeeshoConfig', 'lib/profitLoss/resolveTemplate.js — readHeaderValue (fixedValues)'],
    headers: ['Status', 'Cancelled', 'RTO', 'Lost', 'Customer Return', 'Exchange', 'Unsettled Amount', 'Unsettled Order'],
  },
  flipkart: {
    title: 'Flipkart rules',
    intro: 'Rules for Flipkart only. Meesho, Myntra and Amazon are not changed by them. Flipkart has two files: the Order Report (sheet “Orders”, one line per order item, status in “order_item_status”) and the Settled Transaction Report (the payments, with a “Return Type” column).',
    rules: [
      ['Which status is read', 'Flipkart_Status (and so “Status”) reads the Order Report’s order_item_status: DELIVERED, CANCELLED, RETURNED, RETURN_REQUESTED… The Settled Transaction Report’s Return Type goes to Flipkart_Return Type only — it is never used as the order’s status.'],
      ['Product cost: from the Order Report status only', FLIPKART_COST_RULE],
      ['CANCELLED → no product cost', 'Product Cost, Product GST In and Final Product Cost are blank on every row of the order, so they are not in any total, card or P&L. Only when no line of the same order says DELIVERED or SHIPPED — one item cancelled and another delivered keeps its cost.'],
      ['RETURNED → no product cost', 'The product came back to you, so the order takes no product cost. One line of the order saying RETURNED is enough.'],
      ['RETURN_REQUESTED → no product cost', 'The customer asked for a return, so the order is treated like RETURNED: no product cost.'],
      ['Upload File & Cost Sheet tab and SKU Cost sheet', FLIPKART_UPLOAD_RULE + ' Only that tab’s table and that sheet — Title Cards and every other tab still count every row.'],
      ['No Order Report line → cost stays', 'A Settled Transaction Report row whose order is not in any uploaded Order Report has no status, so it keeps its product cost. Upload the Order Report for the same months to fix this.'],
      ['All Orders: each OD number once (duplicates removed)', `${FLIPKART_ALL_ORDERS_RULE} Example, October Order Report: 2,185 item lines = 2,135 OD orders (47 OD orders have more than one item, 50 extra lines) → All Orders shows 2,135.`],
      ['Dispatch To RTO %: cancelled after dispatch is RTO', `${FLIPKART_RTO_PERCENT_RULE} Example, October (Oct + Nov Settled Transaction Reports): 2,185 items − 206 cancelled before dispatch = 1,979 dispatched; 355 RTO, 98 of them cancelled after dispatch (return reason order_cancelled, order_cancelled_by_seller_support, shield_cancellation, Cancelled by client) → 355 × 100 ÷ 1,979 = 17.94%. Without those 98 it would be 12.99%, which is not used.`],
      ['Exchange', FLIPKART_EXCHANGE_RULE],
      ['Lost', FLIPKART_LOST_RULE],
      ['Net Order', FLIPKART_NET_ORDER_RULE],
      ['Fines are not orders', 'Lines of the Settled Transaction Report’s Fines sheet (Transaction Name “Fines”) have only a Transaction ID, no Order ID. Their Order-Id reads blank, so All Orders, Delivered, Dispatch Order… never count them. Their money still counts in every total. Before, the 4 October fines (₹−30, −240, −240, −120) were counted as 4 orders: 2,189 instead of 2,185.'],
      ['Office Expense and Min Payout stay', 'Only Product Cost, Product GST In and Final Product Cost are taken off. Office Expense (Per Order) and Min Payout stay on every order.'],
      ['Your saved rows are not changed', 'These rules are worked out when the numbers are made. The rows and costs saved in your account stay as you uploaded them; a blank Product GST In / Final Product Cost on a cancelled or returned order is this rule, not a missing cost.'],
    ],
    where: ['lib/profitLoss/flipkartRules.js — flipkartCostStatus, flipkartUploadRows, isFlipkartRow', 'lib/profitLoss/skuCosts.js — withoutCameBackCosts', 'lib/profitLoss/calculationTasks.js — pricedOptions, orderReaders (statusOf)'],
    headers: ['Status', 'Dispatch To RTO %', 'Exchange', 'Lost', 'Net Order', 'Product Cost', 'Product GST In', 'Final Product Cost'],
  },
  myntra: {
    title: 'Myntra rules',
    intro: 'Rules for Myntra only. Meesho, Flipkart and Amazon are not changed by them. Myntra has the Seller Orders Report (one line per order item, with its SKU and Size), the Return Delivery Report and Seller Returns Report (SKU, no Size) and the Payment file (no SKU, no Size).',
    rules: [
      ['Unsettled order — in short', 'A Myntra order is unsettled when its status is C (delivered), it has no Return Type, and NO row of it has a Transaction-Id. It counts once in Unsettled Order; its Dispatch Amount goes into Unsettled Amount.'],
      ['Dates: only orders placed in the dates you pick', MYNTRA_ORDER_DATE_RULE],
      ['Payment files before and after November 2026', MYNTRA_COLUMNS_RULE],
      ['Payments: NEFT_Ref is the Transaction-Id', MYNTRA_PAYMENT_RULE],
      ['Payments: example', 'One order paid ₹258.40 in one Payment file and ₹82.52 in another: its settlement is ₹340.92. Before 30 Dec 2026 only the last file’s ₹82.52 was kept.'],
      ['Upload order and repeated uploads', MYNTRA_COPY_RULE],
      ['Rows saved before 30 Dec 2026', 'Payments lost or mixed up by the old way cannot be put right from the saved rows. Delete the account’s Myntra orders once (Position Settings › Orders), then upload all its Myntra files again.'],
      ['Payment lines with no Order-Id', 'Lines of the Payment file with Order_Type “NOD” have no seller_order_id. They belong to no order, so they are not added and their amount is in no total.'],
      ['Exchange', MYNTRA_EXCHANGE_RULE],
      ['Lost', MYNTRA_LOST_RULE],
      ['Net Order', MYNTRA_NET_ORDER_RULE],
      ['Orders with 2 or more products: each by itself', MYNTRA_LINE_RULE],
      ['Dispatch Amount, Return Amount and Net Sales', MYNTRA_SALE_RULE],
      ['Product cost: delivered items only', MYNTRA_DELIVERED_COST_RULE],
      ['Product cost: an order with 2 or more products', MYNTRA_ITEM_COST_RULE],
      ['Fees and tax: refunds are taken off', MYNTRA_REFUND_RULE],
      ['Fees and tax: which columns are read', MYNTRA_TAX_RULE],
      ['Fees and tax: formulas used', MYNTRA_TAX_FORMULAS],
      ['P&L: Tax Ledger is not counted', MYNTRA_NO_TAX_RULE],
      ['Unsettled: delivered orders only, each counted once', MYNTRA_DELIVERED_RULE],
      ['Unsettled: example', 'October 2026 orders: the old formula counted every order not cancelled and showed 27 — 21 RTO orders, and 5 delivered orders of which one has 2 items (counted 2 times). Now it shows 5, ₹4,360.'],
      ['Unsettled: by the whole order', MYNTRA_UNSETTLED_RULE],
      ['Unsettled: upload the next months’ payments too', 'The dashboard knows an order is paid only from an uploaded Payment file. Myntra pays many orders in the month after. Example, October orders: with only October’s Payment files about 155 orders look unsettled; with November’s too, 5.'],
      ['Unsettled formulas used', `The formulas in Template Settings are read with “[Myntra Paid Order], "="” added, “[Myntra_Status], "<>F"” as delivered with no return, and — Unsettled Order only — “[Myntra Same Order], "="”. So Unsettled Order: ${myntraUnsettledFormula('IF(COUNT([Account Name], "Myntra*") > 0, COUNTUNIQUE([Order-Id], [Transaction-Id], "=", [Myntra_Status], "C", [Myntra_Return Type], "="), 1/0)')}. Unsettled Amount: ${myntraUnsettledFormula('IF(COUNT([Account Name], "Myntra*") > 0, SUM([Myntra_Dispatch Amount], [Transaction-Id], "=", [Myntra_Status], "C", [Myntra_Return Type], "="), 1/0)')}. “Myntra Paid Order” is a hidden value: Yes on every row of a paid order. “Myntra Same Order”: Yes on each further item of an unpaid order.`],
      ['Upload File & Cost Sheet tab: Seller Orders Report only', `${MYNTRA_UPLOAD_RULE} Only that tab’s table and that sheet — Title Cards and every other tab still count every row.`],
      ['Why: the Size', 'Only the Seller Orders Report has a size column. A return row gets its Size when the same order is in an uploaded Seller Orders Report. Example, July files: 136 of 310 Return Delivery rows and 75 of 423 Seller Returns rows are orders placed before July, so they had no Size and made lines with a blank Size.'],
      ['How a row is told', 'By its Size: a Myntra row with a Size has its Seller Orders Report line; one with no Size does not, so it is left out of that table and sheet.'],
      ['A SKU is missing there?', 'Upload the Seller Orders Report of the month the order was placed. With no Seller Orders Report uploaded, that tab shows no Myntra SKU.'],
      ['Your saved rows are not changed', 'The return and payment rows stay in your account as you uploaded them. Only this one table and sheet leave them out.'],
    ],
    where: ['lib/profitLoss/myntraRules.js — myntraUploadRows, withMyntraPaidOrders, withMyntraExchangeLost, withMyntraTaxLines, myntraItemReader, withMyntraOfficeOnce, withMyntraDeliveredCosts, withMyntraOrderDates, withMyntraOrderLines, withMyntraSaleOnce, withMyntraHeaders, myntraTransactionReading, myntraStaleCopies, myntraRepeatedRows', 'lib/profitLoss/effectiveConfig.js — readingConfig', 'lib/profitLoss/mergeRows.js — replaceEarlierCopies, withoutStaleCopies', 'lib/profitLoss/rowsPayload.js — buildExtractedRowsPayload', 'lib/profitLoss/calculationTasks.js — withEveryRow, pricedOptions', 'components/dashboard/DashboardWorkspace.jsx — onDownloadSkuTemplate'],
    headers: ['Transaction-Id', 'Order Wise Settlement', 'Size', 'Exchange', 'Lost', 'Net Order', 'Unsettled Amount', 'Unsettled Order', 'Pending Order Id'],
  },
};

// ── a header ──────────────────────────────────────────────────────────────
const nameKey = (s) => String(s ?? '').trim().toLowerCase();
const MP_CHECK = /COUNT\(\s*\[Account Name\]\s*,\s*["“]([^"”*]+)\*["”]\s*\)\s*>\s*0/gi;
const FIXED_WORDS = {
  [ACCOUNT_NAME_KEY]: 'The Marketplace_Brand picked at upload.',
  [LOW_SETTLEMENT_KEY]: 'Worked out by the dashboard: an order that was paid, did not come back, and was paid less than its Min Payout (or its Product Cost, when no Min Payout is typed).',
  [REVIEW_KEY]: 'Yes / No picked on the dashboard. No until someone picks Yes.',
  [REVIEW_REASON_KEY]: 'The reason typed on the dashboard. It counts only while Review is Yes.',
};

// `marketplaces` = the dashboard's templates, [{ id, name, fileSlots }].
const slotsOf = (m) => m.fileSlots || m.config?.fileSlots || [];
export const marketplaceNames = (marketplaces) => (marketplaces || []).filter((m) => m?.id)
  .map((m) => ({ id: m.id, name: String(m.name ?? m.marketplaceName ?? m.config?.marketplace?.name ?? '').trim(), slots: slotsOf(m) }));

function placesOf(header, mp) {
  const sources = header?.marketplaceReading?.byMarketplace?.[mp.id]?.sources || [];
  const seen = new Set();
  return sources.map((s) => {
    const file = mp.slots.find((x) => x.id === s.slot)?.label || 'File';
    return [file, s.sheet, s.column].filter(Boolean).join(' › ');
  }).filter((t) => !seen.has(t) && seen.add(t));
}

// One header's rule → { name, description, formula, lines, fixed, per: [{
// name, header, formula, lines, columns, unmapped, problem }] } — `per` one entry per
// marketplace it is set for.
export function headerRule(header, config, marketplaces) {
  const headers = config?.headers || [];
  const byId = new Map(headers.map((h) => [h.id, h]));
  const isFormula = (h) => h?.type === 'formula' && String(h.formula || '').trim() !== '';
  const per = [];
  for (const mp of marketplaces) {
    const subs = (header.fromHeadersByMarketplace?.[mp.id] || []).map((id) => byId.get(id)).filter(Boolean);
    const list = subs.length ? subs : [header];
    for (const h of list) {
      const formula = h !== header && isFormula(h) ? h.formula : '';
      const columns = formula ? [] : placesOf(h, mp);
      if (!formula && !columns.length && (h === header || header.fixedKey)) continue;
      const wrong = [...String(formula).matchAll(MP_CHECK)].map((m) => m[1].trim()).filter((n) => nameKey(n).replace(/_$/, '') !== nameKey(mp.name));
      per.push({
        name: mp.name,
        header: h.name,
        formula,
        lines: formula ? explainFormula(h, headers) : [],
        columns,
        unmapped: !formula && !columns.length,
        problem: wrong.length ? `This ${mp.name} formula checks for ${[...new Set(wrong)].join(', ')} accounts, so it does not work on ${mp.name} rows. Correct it in Template Settings › Header.` : '',
      });
    }
  }
  return {
    id: header.id,
    name: header.name,
    description: header.description || '',
    formula: isFormula(header) ? header.formula : '',
    lines: isFormula(header) ? explainFormula(header, headers) : [],
    fixed: header.fixedKey ? FIXED_WORDS[header.fixedKey] || (per.length ? '' : 'Typed on the dashboard, or uploaded with your SKU Cost sheet — per SKU and Size.') : '',
    per,
  };
}

export const headersNamed = (config, names) => names
  .map((n) => (config?.headers || []).find((h) => !h.marketplaceLink && nameKey(h.name) === nameKey(n))).filter(Boolean);

// How a tab's Total row makes one column's number (tableTotals.js): the tab's
// own rule, else — Auto — a formula that divides is worked out again on the
// totals, anything else follows the header's Sum / Avg button.
export function totalModeOf(tab, h) {
  const rule = tab?.totals?.[h.id];
  if (rule?.mode && rule.mode !== 'auto') return rule.mode;
  if (h.type === 'formula' && combineOf(h) !== 'avg' && String(h.formula || '').includes('/') && !aggregateCalls(h.formula).length) return 'ratio';
  return combineOf(h);
}

// How a tab's Total row is made for one header, in words.
export function totalRuleWords(tab, header) {
  const rule = tab?.totals?.[header.id];
  const mode = rule?.mode && rule.mode !== 'auto' ? rule.mode : null;
  if (['text', 'alphanumeric', 'date'].includes(header.type) && !mode) return { text: 'No total (it is not a number).', warn: '' };
  const isPct = header.format === 'pct';
  const avgWarn = isPct ? 'This is the average of the rows. A Title Card divides the totals, so its % can be different. Set the Total row to Formula to get the same %.' : '';
  switch (totalModeOf(tab, header)) {
    case 'ratio': return { text: 'The same formula, worked out on the totals.', warn: '' };
    case 'sum': return { text: 'All rows added up (an order on two rows is counted once).', warn: '' };
    case 'avg': return { text: 'Average of the rows.', warn: avgWarn };
    case 'formula': return { text: `Worked out from the other totals: ${rule?.formula || ''}`, warn: '' };
    case 'none': return { text: 'No total.', warn: '' };
    case 'count': return { text: 'How many rows have a value.', warn: '' };
    case 'min': return { text: 'The smallest row.', warn: '' };
    case 'max': return { text: 'The biggest row.', warn: '' };
    default: return { text: '', warn: '' };
  }
}

// ── a tab ─────────────────────────────────────────────────────────────────
const PLAIN_DATES = /upload|low settlement|pending settlement|banking/i; // DashboardWorkspace PLAIN_DATE_TABS

export function tabRules(tab, config, { overview = false } = {}) {
  const byId = new Map((config?.headers || []).map((h) => [h.id, h]));
  const names = (ids) => (ids || []).map((id) => byId.get(id)?.name).filter(Boolean);
  const levels = overview ? overviewLevelIds(tab).map((id) => byId.get(id)).filter(Boolean) : [];
  const required = overview ? names(tab.requiredHeaderIds) : [];
  const mp = tabMarketplace(config, tab.id);
  const own = accountsMarketplace(config, tab.id);
  const rules = [];
  rules.push(['Marketplace', mp ? `Only ${mp.name} rows (Account Name starts with ${mp.name}_). Every other marketplace is left out — cards and table.` : 'Every marketplace.']);
  rules.push(['Account Names', own ? `The filter lists only ${own.name} accounts.` : 'The accounts picked in the filter.']);
  rules.push(['Date', PLAIN_DATES.test(tab.name || '') ? 'Always Settlement Date Wise (this tab has no switch): Order Date, else the paid date.' : 'Order Date for orders. Lines with no Order Date follow the Settlement / Order Date Wise switch.']);
  if (levels.length) {
    rules.push(['Table levels', levels.map((h) => h.name).join(' → ')]);
    const first = levels[0];
    const ids = [RESERVED_HEADER_IDS.orderId, RESERVED_HEADER_IDS.transactionId];
    const bySku = !ids.includes(first.id) && /sku/i.test(first.name);
    if (bySku || first.id === RESERVED_HEADER_IDS.orderId) {
      rules.push(['Orders shown', 'Every Order-Id: paid or not paid, with or without a Transaction-Id or SKU. There is no transaction filter here.']);
      rules.push(['Rows the table hides', 'Only lines that are not orders: ads, storage, GST lines… They have no Order-Id. The Title Cards still count their money.']);
    } else if (first.id === RESERVED_HEADER_IDS.transactionId) {
      rules.push(['Rows shown', 'This tab is a list of payments, one per Transaction-Id. An order not paid yet has no payment, so it is not in this list.']);
    } else {
      rules.push(['Rows shown', `Only rows with a ${first.name}. All other rows are left out of the table.`]);
    }
    if (/low settlement order.?id/i.test(first.name)) rules.push(
      ['Low Settlement Order-Id', 'An order paid LESS than it should be: it has a Transaction-Id, it never came back (no Return, RTO, Exchange, Replacement or Cancelled), and its Order Wise Settlement over all its rows is less than its SKU’s Min Payout (no Min Payout typed: its Final Product Cost).'],
      ['Low Settlement Amount', `${LOW_SETTLEMENT_AMOUNT_RULE} Every marketplace (Meesho, Flipkart, Myntra, Amazon). Set in Template Settings › Header with the Apply button.`],
      ['Only orders that received a payment', 'An order shows here only when at least one of its rows has an Order Wise Settlement above ₹0 — money really received. An order whose only rows are money taken back (minus amounts) received no payment in the uploaded files, so it is not in this tab. Example: Flipkart 338527622957494100 — only its November line is uploaded: Sale Amount −353, Bank Settlement −350.98 (taken back); its sale was paid in September, not uploaded → not shown.'],
    );
    if (/pending order id/i.test(first.name)) rules.push(['Pending Order Id', 'The Order-Id of an order with no Transaction-Id that is not cancelled. This is the only tab that picks orders this way.'], ['Last status', 'An order whose last status is RTO_COMPLETE or Cancelled is left out, even with no Transaction-Id. The last status is the line with the latest date in the Orders file.']);
  } else {
    rules.push(['Table rows', 'One row per Account Name + SKU + Size (and Order-Id / Transaction-Id when the tab shows that column). No row is hidden.']);
  }
  if (required.length) rules.push(['Rows must have a value in', required.join(', ')]);
  if (!overview && /upload/i.test(String(tab.name ?? ''))) rules.push(['Meesho SKU lines', MEESHO_UPLOAD_RULE], ['Myntra SKU lines', MYNTRA_UPLOAD_RULE]);
  if (Object.keys(defaultTabFilters(tab, config?.headers)).length) rules.push(['Review filter', 'The table opens showing only Review = No (Yes is unticked). Change or clear it in the Review column\'s filter. Title Cards are not filtered.']);
  return rules;
}
