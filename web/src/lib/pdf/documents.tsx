 
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { Bill, Firm, Party } from "@/lib/types";
import type { LedgerEntry, PartySummary } from "@/lib/calc";
import type { TradeReportData } from "@/lib/reports";
import { billQty, billSubtotal, billTotal, chargeLabel, chargeLines } from "@/lib/calc";
import { amountInWords, daysBetween, fmtDate, fmtDateLong, fmtTime, num } from "@/lib/format";

// Built-in PDF fonts have no ₹ glyph, so PDFs use "Rs."
const rs = (n: number) => `Rs. ${num(n)}`;

const s = StyleSheet.create({
  page: { padding: 36, fontSize: 9.5, fontFamily: "Helvetica", color: "#151515" },
  head: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 2, borderBottomColor: "#151515", paddingBottom: 10, marginBottom: 14 },
  logo: { width: 30, height: 30, borderRadius: 8, backgroundColor: "#CC4410", color: "#fff", fontFamily: "Helvetica-Bold", fontSize: 13, textAlign: "center", paddingTop: 8, marginRight: 10 },
  firm: { fontFamily: "Helvetica-Bold", fontSize: 14 },
  muted: { color: "#555" },
  title: { fontFamily: "Helvetica-Bold", color: "#B33B0B", fontSize: 11, letterSpacing: 1, textAlign: "right" },
  label: { fontSize: 7.5, color: "#6B6B6B", letterSpacing: 1, marginBottom: 2 },
  bold: { fontFamily: "Helvetica-Bold" },
  row: { flexDirection: "row" },
  th: { backgroundColor: "#F2F2F2", flexDirection: "row", paddingVertical: 5, paddingHorizontal: 4, fontFamily: "Helvetica-Bold" },
  tr: { flexDirection: "row", paddingVertical: 5, paddingHorizontal: 4, borderBottomWidth: 0.5, borderBottomColor: "#E0E0E0" },
  box: { borderWidth: 0.7, borderColor: "#DDDDDD", borderRadius: 6, padding: 8 },
  total: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 2, borderTopColor: "#151515", paddingTop: 6, marginTop: 4, fontFamily: "Helvetica-Bold", fontSize: 12 },
  foot: { position: "absolute", bottom: 28, left: 36, right: 36, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: "#777", borderTopWidth: 0.5, borderTopColor: "#DDD", paddingTop: 6 },
  stat: { flex: 1, backgroundColor: "#F4F4F4", borderRadius: 6, padding: 8, marginRight: 6 },
});

function Header({ firm, title, no, date }: { firm: Firm; title: string; no: string; date: string }) {
  return (
    <View style={s.head}>
      <View style={s.row}>
        <Text style={s.logo}>{firm.shortName}</Text>
        <View>
          <Text style={s.firm}>{firm.name}</Text>
          <Text style={s.muted}>{firm.business} · {firm.address}</Text>
          <Text style={s.muted}>{firm.phone} · Licence {firm.licenceNo}</Text>
        </View>
      </View>
      <View>
        <Text style={s.title}>{title}</Text>
        <Text style={[s.bold, { textAlign: "right", fontSize: 11 }]}>{no}</Text>
        <Text style={[s.muted, { textAlign: "right" }]}>{date}</Text>
      </View>
    </View>
  );
}

function Footer({ generated }: { generated: string }) {
  return (
    <View style={s.foot} fixed>
      <Text>Computer-generated document · MandiKhata · {generated}</Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );
}

export function BillDocument({ bill, party, firm, summary, showBalance = true }: { bill: Bill; party: Party; firm: Firm; summary?: PartySummary; showBalance?: boolean }) {
  const charges = chargeLines(bill);
  const total = billTotal(bill);
  const prev = summary ? summary.balance - (bill.status === "saved" && bill.mode === "udhaar" ? total - (bill.paidNow ?? 0) : 0) : 0;
  const due = prev + (bill.mode === "udhaar" ? total - (bill.paidNow ?? 0) : 0);
  return (
    <Document title={`${bill.no} ${party.name}`} author={firm.name}>
      <Page size="A4" style={s.page}>
        <Header firm={firm} title={bill.kind === "sale" ? "SALE BILL" : "PURCHASE ENTRY"} no={bill.no} date={`${fmtDateLong(bill.date)} · ${fmtTime(bill.date)}`} />
        <View style={[s.row, { marginBottom: 14 }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>{bill.kind === "sale" ? "BILLED TO" : "BOUGHT FROM"}</Text>
            <Text style={[s.bold, { fontSize: 11 }]}>{party.name}</Text>
            <Text style={s.muted}>{party.address ?? party.city} · {party.code}</Text>
            {party.phone ? <Text style={s.muted}>+91 {party.phone}</Text> : null}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>PAYMENT</Text>
            <Text style={[s.bold, { fontSize: 11 }]}>{bill.mode === "udhaar" ? `Udhaar${bill.dueDate ? ` · due ${fmtDateLong(bill.dueDate)}` : ""}` : bill.mode === "upi" ? "UPI" : "Cash"}</Text>
            <Text style={s.muted}>{bill.vehicleNo ? `Vehicle ${bill.vehicleNo}` : `${party.creditDays}-day terms`}{bill.status === "draft" ? " · DRAFT" : ""}</Text>
          </View>
        </View>
        <View style={s.th}>
          <Text style={{ width: 18 }}>#</Text>
          <Text style={{ flex: 3 }}>Commodity</Text>
          <Text style={{ flex: 1, textAlign: "right" }}>Bags</Text>
          <Text style={{ flex: 1.2, textAlign: "right" }}>Qty (qtl)</Text>
          <Text style={{ flex: 1.2, textAlign: "right" }}>Rate</Text>
          <Text style={{ flex: 1.6, textAlign: "right" }}>Amount</Text>
        </View>
        {bill.items.map((it, i) => (
          <View key={it.id} style={s.tr}>
            <Text style={{ width: 18 }}>{i + 1}</Text>
            <Text style={{ flex: 3 }}>{it.commodity} {it.variety}</Text>
            <Text style={{ flex: 1, textAlign: "right" }}>{it.bags}</Text>
            <Text style={{ flex: 1.2, textAlign: "right" }}>{it.qty.toFixed(2)}</Text>
            <Text style={{ flex: 1.2, textAlign: "right" }}>{num(it.rate)}</Text>
            <Text style={{ flex: 1.6, textAlign: "right" }}>{num(it.qty * it.rate)}</Text>
          </View>
        ))}
        <View style={{ marginLeft: "45%", marginTop: 6 }}>
          <View style={[s.row, { justifyContent: "space-between", paddingVertical: 2 }]}>
            <Text style={s.muted}>Subtotal · {billQty(bill).toFixed(2)} qtl</Text>
            <Text>{num(billSubtotal(bill))}</Text>
          </View>
          {charges.map((c) => (
            <View key={c.id} style={[s.row, { justifyContent: "space-between", paddingVertical: 2 }]}>
              <Text style={s.muted}>{chargeLabel(c)}</Text>
              <Text>{c.amount < 0 ? `- ${num(-c.amount)}` : num(c.amount)}</Text>
            </View>
          ))}
          <View style={s.total}>
            <Text>{bill.kind === "sale" ? "Bill total" : "Payable"}</Text>
            <Text>{rs(total)}</Text>
          </View>
        </View>
        <Text style={[s.muted, { marginTop: 8 }]}>In words: {amountInWords(total)}</Text>
        {showBalance && summary && bill.kind === "sale" ? (
          <View style={[s.row, { marginTop: 16 }]}>
            <View style={[s.box, { flex: 1, marginRight: 10 }]}>
              <Text style={[s.bold, { marginBottom: 4 }]}>Account summary</Text>
              <View style={[s.row, { justifyContent: "space-between" }]}><Text>Previous balance</Text><Text>{rs(prev)}</Text></View>
              <View style={[s.row, { justifyContent: "space-between" }]}><Text>This bill (udhaar)</Text><Text>{rs(bill.mode === "udhaar" ? total - (bill.paidNow ?? 0) : 0)}</Text></View>
              <View style={[s.row, { justifyContent: "space-between", borderTopWidth: 0.5, borderTopColor: "#DDD", marginTop: 3, paddingTop: 3 }]}><Text style={s.bold}>Total due</Text><Text style={s.bold}>{rs(due)}</Text></View>
              {summary.overdue > 0 ? <Text style={{ color: "#B3261E", marginTop: 4 }}>{rs(summary.overdue)} is past due — please pay at the earliest.</Text> : null}
            </View>
            <View style={[s.box, { width: 120, alignItems: "center" }]}>
              <View style={{ width: 70, height: 70, borderWidth: 0.7, borderStyle: "dashed", borderColor: "#999", alignItems: "center", justifyContent: "center" }}>
                <Text style={s.muted}>UPI QR</Text>
              </View>
              <Text style={[s.muted, { marginTop: 4, fontSize: 8 }]}>Pay to {firm.upiId}</Text>
            </View>
          </View>
        ) : null}
        <View style={{ marginTop: 40, alignItems: "flex-end" }}>
          <View style={{ width: 150, borderBottomWidth: 0.7, borderBottomColor: "#151515", height: 24 }} />
          <Text style={{ marginTop: 3 }}>For {firm.name}</Text>
        </View>
        <Footer generated={fmtDateLong(new Date())} />
      </Page>
    </Document>
  );
}

const drcr = (n: number) => `${num(Math.abs(n))} ${n >= 0 ? "Dr" : "Cr"}`;

/** Period printed on statements / books, e.g. "23 Oct 2026 – 21 Nov 2026". */
export const periodText = (from: string, to: string) => (from === to ? fmtDateLong(from) : `${fmtDateLong(from)} – ${fmtDateLong(to)}`);

export function StatementDocument({
  party,
  firm,
  entries,
  summary,
  period,
  broughtForward,
  closing,
}: {
  party: Party;
  firm: Firm;
  entries: LedgerEntry[];
  summary: PartySummary;
  /** Set when the statement covers a chosen date range. */
  period?: { from: string; to: string };
  /** Balance before the period starts (only when there were earlier entries). */
  broughtForward?: number;
  /** Balance at the end of the period; defaults to the current balance. */
  closing?: number;
}) {
  const dr = entries.reduce((a, e) => a + e.dr, 0);
  const cr = entries.reduce((a, e) => a + e.cr, 0);
  const end = closing ?? summary.balance;
  const range = period ? periodText(period.from, period.to) : entries.length ? `${fmtDate(entries[0].date)} – ${fmtDate(entries[entries.length - 1].date)}` : "";
  return (
    <Document title={`Statement ${party.name}`} author={firm.name}>
      <Page size="A4" style={s.page}>
        <Header firm={firm} title="PARTY STATEMENT" no={party.name} date={range} />
        <Text style={s.label}>STATEMENT FOR</Text>
        <Text style={[s.bold, { fontSize: 11 }]}>{party.name} · {party.city}</Text>
        <Text style={[s.muted, { marginBottom: 12 }]}>{party.creditLimit ? `Credit limit ${rs(party.creditLimit)} · ` : ""}Terms {party.creditDays} days</Text>
        <View style={s.th}>
          <Text style={{ flex: 1 }}>Date</Text>
          <Text style={{ flex: 1.1 }}>Voucher</Text>
          <Text style={{ flex: 3 }}>Particulars</Text>
          <Text style={{ flex: 1.3, textAlign: "right" }}>Dr</Text>
          <Text style={{ flex: 1.3, textAlign: "right" }}>Cr</Text>
          <Text style={{ flex: 1.5, textAlign: "right" }}>Balance</Text>
        </View>
        {broughtForward !== undefined && period && (
          <View style={[s.tr, { backgroundColor: "#FAFAFA" }]} wrap={false}>
            <Text style={{ flex: 1 }}>{fmtDate(period.from)}</Text>
            <Text style={{ flex: 1.1 }}>—</Text>
            <Text style={[s.bold, { flex: 3 }]}>Balance brought forward</Text>
            <Text style={{ flex: 1.3 }} />
            <Text style={{ flex: 1.3 }} />
            <Text style={[s.bold, { flex: 1.5, textAlign: "right" }]}>{drcr(broughtForward)}</Text>
          </View>
        )}
        {!entries.length && (
          <View style={s.tr}>
            <Text style={[s.muted, { flex: 1, textAlign: "center", paddingVertical: 8 }]}>No entries in this period.</Text>
          </View>
        )}
        {entries.map((e) => (
          <View key={e.id} style={s.tr} wrap={false}>
            <Text style={{ flex: 1 }}>{fmtDate(e.date)}</Text>
            <Text style={{ flex: 1.1 }}>{e.voucher}</Text>
            <Text style={{ flex: 3 }}>{e.particulars}</Text>
            <Text style={{ flex: 1.3, textAlign: "right" }}>{e.dr ? num(e.dr) : ""}</Text>
            <Text style={{ flex: 1.3, textAlign: "right" }}>{e.cr ? num(e.cr) : ""}</Text>
            <Text style={{ flex: 1.5, textAlign: "right" }}>{num(Math.abs(e.balance))} {e.balance >= 0 ? "Dr" : "Cr"}</Text>
          </View>
        ))}
        <View style={[s.tr, { borderBottomWidth: 0, borderTopWidth: 2, borderTopColor: "#151515", fontFamily: "Helvetica-Bold" }]}>
          <Text style={{ flex: 5.1 }}>Closing balance{period ? ` on ${fmtDate(period.to)}` : ""}</Text>
          <Text style={{ flex: 1.3, textAlign: "right" }}>{num(dr)}</Text>
          <Text style={{ flex: 1.3, textAlign: "right" }}>{num(cr)}</Text>
          <Text style={{ flex: 1.5, textAlign: "right" }}>{drcr(end)}</Text>
        </View>
        <Text style={[s.label, { marginTop: 14 }]}>AGEING OF CURRENT DUES</Text>
        <View style={[s.row, { marginTop: 2 }]}>
          {[
            ["0–15 days", summary.aging.b0],
            ["16–30 days", summary.aging.b16],
            ["31–60 days", summary.aging.b31],
            ["60+ days", summary.aging.b60],
          ].map(([l, v]) => (
            <View key={l as string} style={s.stat}>
              <Text style={s.muted}>{l}</Text>
              <Text style={s.bold}>{rs(v as number)}</Text>
            </View>
          ))}
        </View>
        <Footer generated={fmtDateLong(new Date())} />
      </Page>
    </Document>
  );
}

/* ---------------- account book (cash / UPI / udhaar) ---------------- */

export interface AccountBookData {
  account: "cash" | "upi" | "udhaar";
  from: string;
  to: string;
  /** Cash / UPI only */
  opening?: number;
  rows: { day: string; time: string; voucher: string; particulars: string; sub?: string; inAmt: number; outAmt: number; balance?: number; due?: string }[];
  totalIn: number;
  totalOut: number;
  /** Cash / UPI: closing balance. Udhaar: net outstanding now. */
  closing: number;
}

export function AccountBookDocument({ firm, data }: { firm: Firm; data: AccountBookData }) {
  const udhaar = data.account === "udhaar";
  const name = data.account === "cash" ? "CASH BOOK" : data.account === "upi" ? "UPI BOOK" : "UDHAAR BOOK";
  const single = data.from === data.to;
  const inL = udhaar ? "Given" : "In";
  const outL = udhaar ? "Taken" : "Out";
  return (
    <Document title={`${name} ${periodText(data.from, data.to)}`} author={firm.name}>
      <Page size="A4" style={s.page}>
        <Header firm={firm} title={name} no={single ? fmtDateLong(data.from) : periodText(data.from, data.to)} date={single ? "1 day" : `${daysBetween(data.from, data.to) + 1} days`} />
        <View style={[s.row, { marginBottom: 12 }]}>
          {(udhaar
            ? [["Credit given", data.totalIn], ["Credit taken", data.totalOut], ["Net outstanding now", data.closing]]
            : [["Opening", data.opening ?? 0], ["Total in", data.totalIn], ["Total out", data.totalOut], ["Closing", data.closing]]
          ).map(([l, v]) => (
            <View key={l as string} style={s.stat}>
              <Text style={s.muted}>{l}</Text>
              <Text style={[s.bold, { fontSize: 11 }]}>{rs(v as number)}</Text>
            </View>
          ))}
        </View>
        <View style={s.th}>
          <Text style={{ flex: 1.4 }}>{single ? "Time" : "Date · time"}</Text>
          <Text style={{ flex: 1 }}>Voucher</Text>
          <Text style={{ flex: 3 }}>Particulars</Text>
          <Text style={{ flex: 1.2, textAlign: "right" }}>{inL}</Text>
          <Text style={{ flex: 1.2, textAlign: "right" }}>{outL}</Text>
          <Text style={{ flex: 1.3, textAlign: "right" }}>{udhaar ? "Due" : "Balance"}</Text>
        </View>
        {!udhaar && (
          <View style={s.tr} wrap={false}>
            <Text style={{ flex: 1.4 }}>{single ? "08:00" : fmtDate(data.from)}</Text>
            <Text style={{ flex: 1 }}>—</Text>
            <Text style={[s.bold, { flex: 3 }]}>Opening balance</Text>
            <Text style={{ flex: 1.2 }} />
            <Text style={{ flex: 1.2 }} />
            <Text style={[s.bold, { flex: 1.3, textAlign: "right" }]}>{num(data.opening ?? 0)}</Text>
          </View>
        )}
        {!data.rows.length && (
          <View style={s.tr}>
            <Text style={[s.muted, { flex: 1, textAlign: "center", paddingVertical: 8 }]}>No entries in this period.</Text>
          </View>
        )}
        {data.rows.map((r, i) => (
          <View key={i} style={s.tr} wrap={false}>
            <Text style={{ flex: 1.4 }}>{single ? r.time : `${fmtDate(r.day)} ${r.time}`}</Text>
            <Text style={{ flex: 1 }}>{r.voucher}</Text>
            <View style={{ flex: 3 }}>
              <Text>{r.particulars}</Text>
              {r.sub ? <Text style={[s.muted, { fontSize: 8 }]}>{r.sub}</Text> : null}
            </View>
            <Text style={{ flex: 1.2, textAlign: "right" }}>{r.inAmt ? num(r.inAmt) : ""}</Text>
            <Text style={{ flex: 1.2, textAlign: "right" }}>{r.outAmt ? num(r.outAmt) : ""}</Text>
            <Text style={{ flex: 1.3, textAlign: "right" }}>{udhaar ? (r.due ? fmtDate(r.due) : "—") : num(r.balance ?? 0)}</Text>
          </View>
        ))}
        <View style={[s.tr, { borderBottomWidth: 0, borderTopWidth: 2, borderTopColor: "#151515", fontFamily: "Helvetica-Bold" }]}>
          <Text style={{ flex: 5.4 }}>{udhaar ? "Total" : `Closing balance${single ? "" : ` on ${fmtDate(data.to)}`}`}</Text>
          <Text style={{ flex: 1.2, textAlign: "right" }}>{num(data.totalIn)}</Text>
          <Text style={{ flex: 1.2, textAlign: "right" }}>{num(data.totalOut)}</Text>
          <Text style={{ flex: 1.3, textAlign: "right" }}>{udhaar ? "" : num(data.closing)}</Text>
        </View>
        <Footer generated={fmtDateLong(new Date())} />
      </Page>
    </Document>
  );
}

/* ---------------- sales / purchase report ---------------- */

export function TradeReportDocument({ firm, data }: { firm: Firm; data: TradeReportData }) {
  const sale = data.kind === "sale";
  const single = data.days === 1;
  const share = (v: number) => (data.total ? Math.round((v / data.total) * 100) : 0);
  const title = `${single ? "DAILY " : ""}${sale ? "SALES" : "PURCHASE"} REPORT`;
  const stats: [string, string][] = sale
    ? [
        [`Sales · ${data.count} bills`, rs(data.total)],
        [`Purchase · ${data.otherCount}`, rs(data.otherTotal)],
        ["Gross margin", rs(data.margin)],
        ["Aadhat earned", rs(data.aadhat)],
      ]
    : [
        [`Purchase · ${data.count} entries`, rs(data.total)],
        ["Quantity arrived", `${num(data.qty)} qtl`],
        ["Average rate", data.qty ? `${rs(Math.round(data.total / data.qty))}/qtl` : "—"],
        [`Sales · ${data.otherCount}`, rs(data.otherTotal)],
      ];
  return (
    <Document title={`${title} ${periodText(data.from, data.to)}`} author={firm.name}>
      <Page size="A4" style={s.page}>
        <Header firm={firm} title={title} no={periodText(data.from, data.to)} date={`${data.count} ${sale ? "sale bills" : "purchase entries"}${single ? "" : ` · ${data.days} days`}`} />
        <View style={[s.row, { marginBottom: 12 }]}>
          {stats.map(([l, v]) => (
            <View key={l} style={s.stat}>
              <Text style={s.muted}>{l}</Text>
              <Text style={[s.bold, { fontSize: 11 }]}>{v}</Text>
            </View>
          ))}
        </View>
        <Text style={[s.bold, { marginBottom: 4 }]}>By account</Text>
        <Text style={{ marginBottom: 12 }}>
          Cash {rs(data.cash)} ({share(data.cash)}%) · UPI {rs(data.upi)} ({share(data.upi)}%) · Udhaar {rs(data.udhaar)} ({share(data.udhaar)}%)
        </Text>

        <Text style={[s.bold, { marginBottom: 4 }]}>Commodity-wise</Text>
        <View style={s.th}>
          <Text style={{ flex: 3 }}>Commodity</Text>
          <Text style={{ flex: 1.5, textAlign: "right" }}>{sale ? "Qty sold" : "Qty bought"}</Text>
          <Text style={{ flex: 1.5, textAlign: "right" }}>Avg rate</Text>
          <Text style={{ flex: 1.8, textAlign: "right" }}>{sale ? "Sales" : "Purchase"}</Text>
        </View>
        {data.byCommodity.map((c) => (
          <View key={c.commodity} style={s.tr}>
            <Text style={{ flex: 3 }}>{c.commodity}</Text>
            <Text style={{ flex: 1.5, textAlign: "right" }}>{num(c.qty)} qtl</Text>
            <Text style={{ flex: 1.5, textAlign: "right" }}>{num(c.qty ? Math.round(c.amount / c.qty) : 0)}</Text>
            <Text style={{ flex: 1.8, textAlign: "right" }}>{num(c.amount)}</Text>
          </View>
        ))}

        <Text style={[s.bold, { marginTop: 14, marginBottom: 4 }]}>{sale ? "Buyer-wise" : "Kisan / seller-wise"}</Text>
        <View style={s.th}>
          <Text style={{ flex: 3 }}>{sale ? "Buyer" : "Kisan / party"}</Text>
          <Text style={{ flex: 1.2, textAlign: "right" }}>{sale ? "Bills" : "Entries"}</Text>
          <Text style={{ flex: 1.5, textAlign: "right" }}>Qty</Text>
          <Text style={{ flex: 1.8, textAlign: "right" }}>Amount</Text>
        </View>
        {data.byParty.map((r) => (
          <View key={r.party} style={s.tr} wrap={false}>
            <Text style={{ flex: 3 }}>{r.party}</Text>
            <Text style={{ flex: 1.2, textAlign: "right" }}>{r.count}</Text>
            <Text style={{ flex: 1.5, textAlign: "right" }}>{num(r.qty)} qtl</Text>
            <Text style={{ flex: 1.8, textAlign: "right" }}>{num(r.amount)}</Text>
          </View>
        ))}

        <Text style={[s.bold, { marginTop: 14, marginBottom: 4 }]}>{sale ? "Bills" : "Purchase entries"}</Text>
        <View style={s.th}>
          <Text style={{ flex: 1.5 }}>{single ? "Time" : "Date · time"}</Text>
          <Text style={{ flex: 1.1 }}>{sale ? "Bill" : "Entry"}</Text>
          <Text style={{ flex: 2.6 }}>Party</Text>
          <Text style={{ flex: 2 }}>Items</Text>
          <Text style={{ flex: 1 }}>Account</Text>
          <Text style={{ flex: 1.5, textAlign: "right" }}>Amount</Text>
        </View>
        {!data.bills.length && (
          <View style={s.tr}>
            <Text style={[s.muted, { flex: 1, textAlign: "center", paddingVertical: 8 }]}>No {sale ? "sale bills" : "purchase entries"} in this period.</Text>
          </View>
        )}
        {data.bills.map((b) => (
          <View key={b.no} style={s.tr} wrap={false}>
            <Text style={{ flex: 1.5 }}>{single ? b.time : `${fmtDate(b.day)} ${b.time}`}</Text>
            <Text style={{ flex: 1.1 }}>{b.no}</Text>
            <Text style={{ flex: 2.6 }}>{b.party}</Text>
            <Text style={{ flex: 2 }}>{b.items}</Text>
            <Text style={{ flex: 1 }}>{b.mode}</Text>
            <Text style={{ flex: 1.5, textAlign: "right" }}>{num(b.amount)}</Text>
          </View>
        ))}
        <View style={[s.tr, { borderBottomWidth: 0, borderTopWidth: 2, borderTopColor: "#151515", fontFamily: "Helvetica-Bold" }]}>
          <Text style={{ flex: 8.2 }}>Total · {data.count} {sale ? "bills" : "entries"} · {num(data.qty)} qtl</Text>
          <Text style={{ flex: 1.5, textAlign: "right" }}>{num(data.total)}</Text>
        </View>
        {data.drafts > 0 ? <Text style={[s.muted, { marginTop: 8 }]}>{data.drafts} draft {sale ? "bill(s)" : "entry(ies)"} not included until confirmed.</Text> : null}
        <Footer generated={fmtDateLong(new Date())} />
      </Page>
    </Document>
  );
}
